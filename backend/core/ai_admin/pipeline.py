"""The flow for one group of frames, as a LangGraph graph:

    load -> rules -> tracks -> pick -> judge -> copy -> finish

    load    read the frames, their boxes and their picture fingerprints
    rules   mistakes that are certain without a model. These frames are flagged at once
    tracks  follow each object over the frames, and note doubts
    pick    choose the key frames. A frame that looks the same as a checked frame is not
            sent to the judge: it will copy that frame's verdict
    judge   the judge model checks the key frames, several at the same time. Each verdict
            is saved as soon as it is there
    copy    the similar frames take the verdict of their key frame
    finish  store the tracks, delete temporary files

The graph state holds only ids and small dicts, so it can be checkpointed in Postgres and
a restarted worker can continue a half-done group. The loaded frames live in memory and
are loaded again when they are missing.
"""
import random
import threading
import time
from typing import Dict, List, TypedDict

from . import checks, config, store
from .judge import FrameContext


class FlowState(TypedDict, total=False):
    # {'project': id, 'mode': 'shadow' | 'live', 'batch': id, 'sequence': str, 'targets': [image ids]}
    group: dict
    # {image id as text: [issue, ...]}
    rules: Dict[str, list]
    doubts: Dict[str, list]
    # {image id as text: {'route': 'rules' | 'judge' | 'copy', 'key': image id or None, 'audit': bool}}
    plan: Dict[str, dict]
    # Image ids (as text) that have their decision.
    done: List[str]
    # Image ids (as text) the judge could not check because the picture or the model server failed.
    failed: List[str]
    counts: Dict[str, int]


class Pipeline:
    def __init__(self, judge, checkpointer=None, detector=None, log=print):
        self.judge = judge
        self.detector = detector or store.Detector()
        self.log = log
        # Decisions of the judge arrive from several threads. They are saved one at a time.
        self._lock = threading.Lock()
        self._windows = {}
        self.graph = self._build(checkpointer)

    # ------------------------------------------------------------ the graph

    def _build(self, checkpointer):
        from langgraph.graph import END, START, StateGraph
        graph = StateGraph(FlowState)
        steps = [('load', self.load), ('rules', self.rules), ('tracks', self.tracks), ('pick', self.pick),
                 ('judge', self.judge_step), ('copy', self.copy), ('finish', self.finish)]
        for name, step in steps:
            graph.add_node(name, step)
        graph.add_edge(START, 'load')
        for (name, _), (after, _) in zip(steps, steps[1:]):
            graph.add_edge(name, after)
        graph.add_edge('finish', END)
        return graph.compile(checkpointer=checkpointer)

    def run(self, group, thread_id):
        """Check one group of frames. Returns (counts of what was decided, image ids that failed)."""
        final = self.graph.invoke({'group': group}, {'configurable': {'thread_id': thread_id}})
        return final.get('counts', {}), [int(i) for i in final.get('failed') or []]

    def resume(self, thread_id):
        """Continue a group that a stopped worker left half done. Returns its counts, or None if there is none."""
        run_config = {'configurable': {'thread_id': thread_id}}
        try:
            state = self.graph.get_state(run_config)
        except Exception:
            return None
        if not state or not state.next:
            return None
        final = self.graph.invoke(None, run_config)
        return final.get('counts', {})

    def forget(self, thread_id):
        """Delete the checkpoints of a finished group, so the table stays small."""
        saver = self.graph.checkpointer
        if saver is not None and hasattr(saver, 'delete_thread'):
            try:
                saver.delete_thread(thread_id)
            except Exception:
                pass

    def _window(self, state):
        """The loaded frames of the running group. Loaded again after a restart."""
        group = state['group']
        key = (group['batch'], group['sequence'], tuple(group['targets']))
        window = self._windows.get(key)
        if window is None:
            from core.models import Project
            project = Project.objects.get(pk=group['project'])
            window = store.load_window(project, group['mode'], group['batch'], group['sequence'], group['targets'])
            if window is not None:
                store.load_fingerprints(window)
                # After a restart the tracks are gone from memory too.
                window.tracks, _ = checks.build_tracks(window.frames)
                self._windows = {key: window}
        return window

    def _targets(self, window, state):
        """The target frames that still need a decision, in frame order."""
        done = set(state.get('done') or [])
        return [f for f in window.frames if f.id in window.targets and str(f.id) not in done]

    # ------------------------------------------------------------ the steps

    def load(self, state):
        window = self._window(state)
        if window is None:
            return {'rules': {}, 'doubts': {}, 'plan': {}, 'done': [], 'counts': {}}
        return {'done': [], 'counts': {}}

    def rules(self, state):
        window = self._window(state)
        if window is None:
            return {}
        found, done, counts = {}, list(state.get('done') or []), dict(state.get('counts') or {})
        for frame in self._targets(window, state):
            issues = checks.rule_issues(frame, window.class_ids)
            if not issues:
                continue
            found[str(frame.id)] = issues
            verdict, source, reason = checks.decide(frame, issues, [])
            self._save(window, frame, 0, verdict, source, reason, {'rules': issues}, counts, opened=False)
            done.append(str(frame.id))
        return {'rules': found, 'done': done, 'counts': counts}

    def tracks(self, state):
        window = self._window(state)
        if window is None:
            return {}
        window.tracks, issues = checks.build_tracks(window.frames)
        return {'doubts': {str(image_id): found for image_id, found in issues.items() if image_id in window.targets}}

    def pick(self, state):
        """Decide for each frame: judge it, or copy the verdict of a frame that looks the same."""
        window = self._window(state)
        if window is None:
            return {}
        doubts = state.get('doubts') or {}
        plan = {}
        key, chain = self._key_before(window)
        for frame in self._targets(window, state):
            same = (key is not None and not doubts.get(str(frame.id)) and chain < config.SIMILAR_CHAIN
                    and checks.looks_same(frame, key))
            if same:
                chain += 1
                plan[str(frame.id)] = {'route': 'copy', 'key': key.id,
                                       'audit': random.random() < config.AUDIT_SHARE}
            else:
                plan[str(frame.id)] = {'route': 'judge', 'key': None, 'audit': False}
                key, chain = frame, 0
        return {'plan': plan}

    def _key_before(self, window):
        """The last checked frame before the group, to compare the first frames with. (frame, chain length) or (None, 0)."""
        first = min((f.position for f in window.frames if f.id in window.targets), default=None)
        before = [f for f in window.frames if first is not None and f.position < first and f.ready]
        if not before:
            return None, 0
        frame = before[-1]
        decision = window.decisions.get(frame.id)
        if decision is None or decision.verdict not in ('verified', 'flagged') or decision.source == 'rules' \
                or decision.boxes_hash != store.boxes_hash(frame.boxes):
            return None, 0
        if decision.source != 'similarity':
            return frame, 0
        key = store.load_key_frame(decision) if decision.key_frame_id else None
        if key is None:
            return None, 0
        key_decision = window.decisions.get(key.id) or self._decision_of(window, key.id)
        if key_decision is None or key_decision.verdict not in ('verified', 'flagged') \
                or key_decision.boxes_hash != store.boxes_hash(key.boxes):
            return None, 0  # the key frame was changed since. Start a new chain.
        window.decisions[key.id] = key_decision
        if window.frame(key.id) is None:
            window.extra_keys[key.id] = key
        # The real length of the chain is not stored. Half the limit is a safe guess.
        return key, config.SIMILAR_CHAIN // 2

    def _decision_of(self, window, image_id):
        from core.models import ReviewDecision
        return ReviewDecision.objects.filter(image_id=image_id, mode=window.mode).order_by('-id').first()

    def judge_step(self, state):
        window = self._window(state)
        if window is None:
            return {}
        plan, doubts = state.get('plan') or {}, state.get('doubts') or {}
        done, counts = list(state.get('done') or []), dict(state.get('counts') or {})
        todo = [f for f in self._targets(window, state)
                if plan.get(str(f.id), {}).get('route') == 'judge' or plan.get(str(f.id), {}).get('audit')]
        if not todo:
            return {}
        contexts = [self._context(window, frame, doubts.get(str(frame.id)) or []) for frame in todo]
        failed = []

        def on_start(ctx, slot):
            frame = ctx.frame
            store.emit(slot, 'open', frame, window.batch.id, store.frame_facts(frame))
            if ctx.doubts:
                store.emit(slot, 'check', frame, window.batch.id, {'doubts': ctx.doubts})
            ctx.emit = lambda kind, data: store.emit(slot, kind, frame, window.batch.id, data)

        def on_done(ctx, slot, result):
            from django.db import connection
            try:
                with self._lock:
                    record(ctx, slot, result)
            finally:
                connection.close()

        def record(ctx, slot, result):
            frame = ctx.frame
            if plan[str(frame.id)].get('audit'):
                # A similar frame that the judge also checked. The copy step compares the two.
                window.audits[frame.id] = result
                return
            if result.get('technical'):
                # The model server failed. Do not blame the annotator: try this frame later.
                counts['failed'] = counts.get('failed', 0) + 1
                failed.append(str(frame.id))
                store.emit(slot, 'verdict', frame, window.batch.id,
                           {'verdict': 'failed', 'reason': result.get('error', '')})
                return
            verdict, source, reason = checks.decide(frame, [], ctx.doubts, result['verdict'], result['error'])
            self._save(window, frame, slot, verdict, source, reason,
                       {'tracks': ctx.doubts, 'judge': result['verdict'], 'judge_error': result['error']},
                       counts, trace=result['trace'], seconds=result['seconds'])
            done.append(str(frame.id))

        self.judge.check_many(contexts, on_start, on_done)
        return {'done': done, 'counts': counts, 'failed': failed}

    def _context(self, window, frame, doubts):
        return FrameContext(
            frame=frame, class_names=window.class_names, rules_text=window.project.ai_review_rules,
            doubts=doubts, previous=window.neighbour(frame, -1), next=window.neighbour(frame, 1),
            tracks=window.tracks, image_path=window.image_path,
            detector=lambda f: self.detector.boxes(window, f))

    def copy(self, state):
        """The similar frames take the verdict of their key frame."""
        window = self._window(state)
        if window is None:
            return {}
        plan = state.get('plan') or {}
        done, counts = list(state.get('done') or []), dict(state.get('counts') or {})
        audits = window.audits
        for frame in self._targets(window, state):
            step = plan.get(str(frame.id)) or {}
            if step.get('route') != 'copy':
                continue
            key_decision = window.decisions.get(step['key'])
            key = window.frame(step['key']) or window.extra_keys.get(step['key'])
            if key is None or key_decision is None or key_decision.verdict not in ('verified', 'flagged') \
                    or key_decision.boxes_hash != store.boxes_hash(key.boxes):
                # The key frame got no clear verdict. This frame is checked by itself next time.
                continue
            verdict, source, reason = checks.decide(frame, [], [], copied=(key_decision.verdict, key.filename))
            if key_decision.verdict == 'flagged':
                reason = f'{reason} {key_decision.reason}'.strip()
            audit = audits.get(frame.id)
            agrees = None
            facts = {'key_frame': key.id}
            if audit is not None and not audit.get('technical'):
                own, _, own_reason = checks.decide(frame, [], [], audit['verdict'], audit['error'])
                agrees = own == verdict
                facts['audit'] = {'verdict': own, 'reason': own_reason, 'judge': audit['verdict']}
            self._save(window, frame, 0, verdict, source, reason, facts, counts, key_frame_id=key.id,
                       audit=audit is not None, audit_agrees=agrees,
                       trace=(audit or {}).get('trace'), opened=audit is not None)
            done.append(str(frame.id))
        return {'done': done, 'counts': counts}

    def finish(self, state):
        window = self._window(state)
        if window is not None:
            try:
                store.save_tracks(window)
            finally:
                window.close()
                self._windows = {}
        return {}

    # ------------------------------------------------------------ saving

    def _save(self, window, frame, slot, verdict, source, reason, facts, counts, trace=None, seconds=0.0,
              key_frame_id=None, audit=False, audit_agrees=None, opened=True):
        """Store the decision of a frame and tell the live view."""
        if not opened:
            # Fast lane: the live view did not see this frame open yet.
            store.emit(slot, 'open', frame, window.batch.id, store.frame_facts(frame))
        decision = store.save_decision(
            window, frame, verdict, source, reason, checks=facts, trace=trace, key_frame_id=key_frame_id,
            audit=audit, audit_agrees=audit_agrees, seconds=seconds,
            model=config.QWEN_MODEL if source == 'judge' or audit else '')
        if decision is None:
            store.emit(slot, 'verdict', frame, window.batch.id,
                       {'verdict': 'changed', 'reason': 'The image changed while it was checked.'})
            counts['changed'] = counts.get('changed', 0) + 1
            return None
        label = decision.verdict if decision.source != 'similarity' else 'similar'
        counts[label] = counts.get(label, 0) + 1
        store.emit(slot, 'verdict', frame, window.batch.id, {
            'decision': decision.id, 'verdict': decision.verdict, 'source': decision.source,
            'reason': decision.reason, 'mode': decision.mode, 'applied': decision.applied,
            'key_frame': key_frame_id, 'judge': (facts or {}).get('judge'),
            'rules': (facts or {}).get('rules'), 'time': time.time()})
        return decision
