"""Measure the AI admin on images that people already reviewed. It changes no image.

    python manage.py ai_admin_eval --project 3 --limit 200

The judge model must be running (turn it on in the AI Verification page first).

Three kinds of test images:

1. clean    Images a person verified. The AI admin should verify them too.
2. seeded   The same images with one mistake put in on purpose: a wrong class, a shifted
            box, a removed box, or an extra box. The AI admin should not verify them.
            This is needed because real mistakes disappear once the annotator fixes them.
3. flagged  Images a person flagged that are not fixed yet. The AI admin should not verify them.

It prints how often the AI admin is right for each kind, and writes every case to a JSON
file. Use the numbers to choose thresholds (core/ai_admin/config.py) and to decide when a
project can go live. The number that matters most is "clean images verified by mistake":
a wrong label that the AI admin lets through.
"""
import copy
import json
import random
import time
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from core.ai_admin import checks, config, store
from core.ai_admin.controller import Controller
from core.ai_admin.frames import Box
from core.ai_admin.judge import FrameContext, Judge
from core.models import FrameNode, Image, Project

SEEDS = ['wrong_class', 'shift', 'drop', 'extra']


def seed_error(frame, kind, class_list, rng):
    """Put one mistake into the boxes of a frame. Returns a sentence about it, or None if not possible."""
    boxes = frame.boxes
    if kind == 'wrong_class':
        others = [c for c in class_list if not boxes or c[0] != boxes[0].class_id]
        if not boxes or not others:
            return None
        box = rng.choice(boxes)
        others = [c for c in class_list if c[0] != box.class_id]
        if not others:
            return None
        new_id, new_name = rng.choice(others)
        old = box.class_name
        box.class_id, box.class_name = new_id, new_name
        return f"a '{old}' box was relabelled '{new_name}'"
    if kind == 'shift':
        if not boxes:
            return None
        box = rng.choice(boxes)
        dx = box.w * 0.7 * rng.choice([-1, 1])
        dy = box.h * 0.7 * rng.choice([-1, 1])
        box.x = min(max(box.x + dx, box.w / 2), 1 - box.w / 2)
        box.y = min(max(box.y + dy, box.h / 2), 1 - box.h / 2)
        return f"a '{box.class_name}' box was moved off its object"
    if kind == 'drop':
        if not boxes:
            return None
        box = rng.choice(boxes)
        boxes.remove(box)
        return f"a '{box.class_name}' box was removed"
    if kind == 'extra':
        if not class_list:
            return None
        size_w = sorted(b.w for b in boxes)[len(boxes) // 2] if boxes else 0.1
        size_h = sorted(b.h for b in boxes)[len(boxes) // 2] if boxes else 0.1
        for _ in range(30):
            x = rng.uniform(size_w / 2, 1 - size_w / 2)
            y = rng.uniform(size_h / 2, 1 - size_h / 2)
            class_id, name = rng.choice(class_list)
            new = Box(-rng.randint(1, 10 ** 9), class_id, name, x, y, size_w, size_h)
            if all(checks.iou(new, b) < 0.05 for b in boxes):
                boxes.append(new)
                return f"a '{name}' box was added where nothing is"
        return None
    return None


class Command(BaseCommand):
    help = 'Measure the AI admin on reviewed images, with seeded mistakes. Changes no image.'

    def add_arguments(self, parser):
        parser.add_argument('--project', type=int, required=True)
        parser.add_argument('--limit', type=int, default=200, help='How many verified images to use.')
        parser.add_argument('--slots', type=int, default=config.SLOTS_SHARED,
                            help='How many frames the judge checks at the same time.')
        parser.add_argument('--seed', type=int, default=1, help='Random seed, so a run can be repeated.')
        parser.add_argument('--no-seeded', action='store_true', help='Skip the images with mistakes put in.')
        parser.add_argument('--out', default='', help='Where to write the JSON report. Default: logs/ai_admin_eval_<time>.json')

    def handle(self, *args, **options):
        project = Project.objects.filter(pk=options['project'], is_deleted=False).first()
        if project is None:
            raise CommandError('Project not found.')
        if project.task_type != 'detection':
            raise CommandError('The AI admin only checks detection projects for now.')
        if not Controller().healthy():
            raise CommandError(f'The judge model does not answer at {config.JUDGE_URL}. Turn it on first.')

        rng = random.Random(options['seed'])
        ai = store.ai_user()
        base = Image.objects.filter(batch__project=project, batch__is_deleted=False, is_active=True)
        verified = list(base.filter(status='verified').exclude(verified_by=ai).exclude(verified_by__isnull=True)
                        .values_list('id', 'batch_id'))
        rng.shuffle(verified)
        verified = verified[:options['limit']]
        flagged = list(base.filter(status='annotated', verification_status='flagged').exclude(flagged_by=ai)
                       .values_list('id', 'batch_id')[:options['limit']])
        if not verified and not flagged:
            raise CommandError('This project has no image that a person verified or flagged.')
        self.stdout.write(f'{len(verified)} verified images, {len(flagged)} flagged images. '
                          f'Judge: {config.JUDGE_URL}, {options["slots"]} at a time.')

        judge = Judge(slots=options['slots'])
        detector = store.Detector()
        cases = []
        started = time.time()
        todo = [(i, b, 'clean') for i, b in verified] + [(i, b, 'flagged') for i, b in flagged]
        batches_ready = set()
        for start in range(0, len(todo), 16):
            chunk = todo[start:start + 16]
            windows, contexts, meta = [], [], {}
            for number, (image_id, batch_id, kind) in enumerate(chunk):
                if batch_id not in batches_ready:
                    from core.models import Batch
                    store.ensure_nodes(Batch.objects.get(pk=batch_id))
                    batches_ready.add(batch_id)
                node = FrameNode.objects.filter(image_id=image_id).first()
                if node is None:
                    continue
                window = store.load_window(project, 'shadow', batch_id, node.sequence, [image_id])
                if window is None:
                    continue
                store.load_fingerprints(window)
                windows.append(window)
                class_list = sorted({(b.class_id, b.class_name) for f in window.frames for b in f.boxes}
                                    | set(zip(sorted(window.class_ids), window.class_names)))
                variants = [(kind, '')]
                if kind == 'clean' and not options['no_seeded']:
                    variants.append((SEEDS[(start + number) % len(SEEDS)], None))
                for variant, note in variants:
                    frames = copy.deepcopy(window.frames)
                    frame = next(f for f in frames if f.id == image_id)
                    if note is None:
                        note = seed_error(frame, variant, class_list, rng)
                        if note is None:
                            continue  # this mistake is not possible on this image
                    rules = checks.rule_issues(frame, window.class_ids)
                    tracks, issues = checks.build_tracks(frames)
                    doubts = issues.get(frame.id, [])
                    # Each test case needs its own frame id, because the judge keys its work on it.
                    case_id = len(cases) + len(meta) + 1
                    case = {'image': image_id, 'filename': frame.filename, 'kind': variant, 'seeded': note,
                            'rules': [i['code'] for i in rules], 'doubts': [i['code'] for i in doubts]}
                    if rules:
                        case.update(verdict='flagged', source='rules', reason=' '.join(i['text'] for i in rules))
                        cases.append(case)
                        continue
                    shown = copy.copy(frame)
                    shown.id = -case_id
                    by_position = {f.position: f for f in frames if f.ready}
                    ctx = FrameContext(
                        frame=shown, class_names=window.class_names, rules_text=store.rules_of(window.batch),
                        doubts=doubts, previous=by_position.get(frame.position - 1),
                        next=by_position.get(frame.position + 1), tracks=tracks,
                        image_path=lambda f, w=window, real=image_id: w.image_path(
                            w.frame(real) if f.id < 0 else f),
                        detector=lambda f, w=window, real=image_id: detector.boxes(w, w.frame(real) if f.id < 0 else f))
                    contexts.append(ctx)
                    meta[shown.id] = (case, frame, doubts)
            results = judge.check_many(contexts) if contexts else {}
            for frame_id, result in results.items():
                case, frame, doubts = meta[frame_id]
                if result.get('technical'):
                    case.update(verdict='failed', source='judge', reason=result['error'])
                else:
                    verdict, source, reason = checks.decide(frame, [], doubts, result['verdict'], result['error'])
                    case.update(verdict=verdict, source=source, reason=reason, seconds=result['seconds'],
                                tools=[t['name'] for t in result['trace']])
                cases.append(case)
            for window in windows:
                window.close()
            self.stdout.write(f'  {min(start + 16, len(todo))} of {len(todo)} images done')

        report = self.summary(cases)
        report['project'] = project.name
        report['seconds'] = round(time.time() - started, 1)
        report['settings'] = {k: getattr(config, k) for k in (
            'SIMILAR_BITS', 'SIMILAR_IOU', 'TRACK_IOU', 'TRACK_MOVE', 'DUPLICATE_IOU', 'TRACK_DOUBT_POLICY',
            'TOOL_ROUNDS', 'JUDGE_IMAGE_SIDE', 'QWEN_MODEL')}
        report['cases'] = cases
        out = Path(options['out'] or f'logs/ai_admin_eval_{time.strftime("%Y%m%d_%H%M%S")}.json')
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, indent=1))
        self.print_summary(report)
        self.stdout.write(f'Every case is in {out}')

    def summary(self, cases):
        groups = {}
        for case in cases:
            row = groups.setdefault(case['kind'], {'total': 0, 'verified': 0, 'flagged': 0, 'unsure': 0, 'failed': 0})
            row['total'] += 1
            row[case['verdict']] = row.get(case['verdict'], 0) + 1
        clean = groups.get('clean', {'total': 0, 'verified': 0, 'failed': 0})
        bad = [g for kind, g in groups.items() if kind != 'clean']
        bad_total = sum(g['total'] - g['failed'] for g in bad)
        bad_passed = sum(g['verified'] for g in bad)
        clean_judged = clean['total'] - clean['failed']
        return {
            'groups': groups,
            # Good images the AI admin would verify by itself: the share of work it takes over.
            'clean_verified': round(clean['verified'] / clean_judged, 4) if clean_judged else None,
            # Wrong images the AI admin would let through. This must be close to zero.
            'bad_verified': round(bad_passed / bad_total, 4) if bad_total else None,
        }

    def print_summary(self, report):
        self.stdout.write('')
        self.stdout.write(f'{"kind":<14}{"images":>8}{"verified":>10}{"flagged":>9}{"recheck":>9}{"failed":>8}')
        for kind, row in report['groups'].items():
            self.stdout.write(f'{kind:<14}{row["total"]:>8}{row["verified"]:>10}{row["flagged"]:>9}'
                              f'{row["unsure"]:>9}{row["failed"]:>8}')
        self.stdout.write('')

        def pct(value):
            return 'no data' if value is None else f'{value * 100:.1f}%'
        self.stdout.write(f'Good images verified by the AI admin:    {pct(report["clean_verified"])}  (higher = less work for people)')
        self.stdout.write(f'Wrong images verified by mistake:        {pct(report["bad_verified"])}  (must be close to 0)')
