"""The judge: a vision model (Qwen on vLLM) that looks at one frame and its boxes.

For each frame a small LangGraph agent runs:

    model  ->  tools  ->  model  ->  ...  ->  submit_verdict

The model may use a tool a few times (look at the frame before or after, zoom into a box,
read the history of a box, ask the detector). Then it must call "submit_verdict". When it
used all its tool rounds, the next call is forced to be submit_verdict.

A tool cannot hand a picture back inside its answer on every server, so a tool answers
with text and the picture follows in the next user message.
"""
import base64
import operator
import queue
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import Annotated, Callable, Dict, List, Optional, TypedDict

from . import config as cfg
from .checks import BOX_VERDICTS, clean_verdict
from .frames import Frame, iou

# BGR colours for the numbered boxes. Strong colours that differ from each other.
COLOURS = [(60, 60, 255), (60, 200, 60), (255, 140, 40), (40, 200, 255), (255, 60, 220),
           (200, 200, 40), (140, 80, 255), (80, 255, 200), (255, 255, 255), (40, 120, 255)]


@dataclass
class FrameContext:
    """Everything the judge may use for one frame."""
    frame: Frame
    class_names: List[str]
    rules_text: str = ''
    doubts: List[dict] = field(default_factory=list)
    previous: Optional[Frame] = None
    next: Optional[Frame] = None
    # {track number: [(frame, box), ...]} of the sequence.
    tracks: Dict[int, list] = field(default_factory=dict)
    # Gives the local file path of a frame's picture, or None.
    image_path: Callable[[Frame], Optional[str]] = lambda frame: None
    # Gives the detector's boxes of a frame as [{'class_name', 'confidence', 'corners'}], or None when there is no detector.
    detector: Callable[[Frame], Optional[list]] = lambda frame: None
    # Called with (kind, data) for the live view.
    emit: Callable[[str, dict], None] = lambda kind, data: None


# ---------------------------------------------------------------- pictures

def _scaled(image, side):
    import cv2
    height, width = image.shape[:2]
    scale = side / max(height, width)
    if scale < 1:
        image = cv2.resize(image, (max(1, round(width * scale)), max(1, round(height * scale))),
                           interpolation=cv2.INTER_AREA)
    return image


def _data_url(image):
    import cv2
    ok, data = cv2.imencode('.jpg', image, [cv2.IMWRITE_JPEG_QUALITY, 88])
    if not ok:
        return None
    return 'data:image/jpeg;base64,' + base64.b64encode(data.tobytes()).decode()


def _pixels(box, width, height):
    return (round(box.x1 * width), round(box.y1 * height), round(box.x2 * width), round(box.y2 * height))


def draw_frame(path, frame, side=None):
    """The picture of a frame with its boxes drawn and numbered. Returns (data url, width, height) or None."""
    import cv2
    image = cv2.imread(path) if path else None
    if image is None:
        return None
    image = _scaled(image, side or cfg.JUDGE_IMAGE_SIDE)
    height, width = image.shape[:2]
    thick = max(2, round(max(height, width) / 500))
    scale = max(0.5, max(height, width) / 1400)
    for number, box in enumerate(frame.boxes, start=1):
        colour = COLOURS[(number - 1) % len(COLOURS)]
        x1, y1, x2, y2 = _pixels(box, width, height)
        cv2.rectangle(image, (x1, y1), (x2, y2), colour, thick)
        label = f'{number} {box.class_name}'
        (tw, th), base = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, scale, thick)
        top = y1 - th - base - 4 if y1 - th - base - 4 >= 0 else y1
        cv2.rectangle(image, (x1, top), (x1 + tw + 6, top + th + base + 4), colour, -1)
        cv2.putText(image, label, (x1 + 3, top + th + 2), cv2.FONT_HERSHEY_SIMPLEX, scale, (0, 0, 0), thick)
    url = _data_url(image)
    return (url, width, height) if url else None


def draw_zoom(path, box):
    """A close view of one box, with some room around it. Returns a data url or None."""
    import cv2
    image = cv2.imread(path) if path else None
    if image is None:
        return None
    height, width = image.shape[:2]
    x1, y1, x2, y2 = _pixels(box, width, height)
    pad_x, pad_y = round((x2 - x1) * 0.4) + 8, round((y2 - y1) * 0.4) + 8
    left, top = max(0, x1 - pad_x), max(0, y1 - pad_y)
    right, bottom = min(width, x2 + pad_x), min(height, y2 + pad_y)
    if right - left < 2 or bottom - top < 2:
        return None
    crop = image[top:bottom, left:right].copy()
    cv2.rectangle(crop, (x1 - left, y1 - top), (x2 - left, y2 - top), (60, 60, 255), 1)
    longest = max(crop.shape[:2])
    if longest < 448:
        factor = 448 / longest
        crop = cv2.resize(crop, (round(crop.shape[1] * factor), round(crop.shape[0] * factor)),
                          interpolation=cv2.INTER_CUBIC)
    return _data_url(_scaled(crop, 768))


# ---------------------------------------------------------------- the prompt and the tools

SYSTEM = """You review object detection labels. A human annotator drew boxes on a video frame, and you check their work. The labels are used to train a detection model.

The annotators are trained and most of their work is right. Every box you report sends the whole image back to the annotator and costs them time. A wrong report also teaches them to ignore you. So be lenient: report only clear mistakes, the kind that would teach a model something wrong. Small flaws do not hurt training and are not worth a report. When you are not sure whether something is a mistake, it is not one: choose "correct".

You get the frame with every box drawn on it. Each box has a number and a class name.

For every box choose one verdict:
- correct: the box holds an object of that class and covers it roughly. This is the normal case.
- wrong_class: the box clearly holds an object of another class from the class list. Give that class in suggested_class. If the object could reasonably be either class (it is small, blurred, far away or partly hidden), the annotator's class stands and the box is correct.
- bad_box: the class is right, but the box misses most of the object, or is far bigger than it (about twice its size or more), or sits mostly beside it.
- not_an_object: you can see clearly that the box holds no object of any listed class.

These are all still correct, do not report them:
- a box that is a little loose, a little tight, or a few pixels off
- a box that cuts off a small part of the object, or includes a little background
- a box around a partly hidden object, drawn around the visible part or around the guessed full shape
- an object you find hard to recognise in the picture. The annotator saw the frame at full size and you may not.

Missed objects: list one only when it is large, clearly visible, clearly of a listed class, and has no box at all. Do not list small, distant, blurred or half-hidden objects, and do not list one because you think it might be there.

Only report what you can see. Do not guess.

You have tools to look closer. Use one when something looks wrong and you want to be sure before you report it. If you are still not sure after looking, the box is correct. You may use tools at most {rounds} times. When you are done, call submit_verdict with a verdict for EVERY box number. Always answer with a tool call, never with plain text."""


def tool_schemas():
    def tool(name, description, properties=None, required=None):
        return {'type': 'function', 'function': {
            'name': name, 'description': description,
            'parameters': {'type': 'object', 'properties': properties or {}, 'required': required or []}}}

    return [
        tool('view_neighbor_frame',
             'Show the frame before or after this one in the video, with the boxes the annotator drew there.',
             {'direction': {'type': 'string', 'enum': ['previous', 'next']}}, ['direction']),
        tool('zoom_box', 'Show a close view of one box of this frame.',
             {'box': {'type': 'integer', 'description': 'The number of the box.'}}, ['box']),
        tool('box_history',
             'Tell where the same object is in the neighbouring frames and which class it has there.',
             {'box': {'type': 'integer', 'description': 'The number of the box.'}}, ['box']),
        tool('detector_boxes', 'List the boxes an automatic detector finds in this frame, to compare.'),
        tool('submit_verdict', 'Give the final verdict for this frame. This ends the check.',
             {'boxes': {'type': 'array', 'description': 'One entry for every box number of the frame.',
                        'items': {'type': 'object', 'properties': {
                            'box': {'type': 'integer'},
                            'verdict': {'type': 'string', 'enum': list(BOX_VERDICTS)},
                            'suggested_class': {'type': 'string', 'description': 'Only for wrong_class.'},
                            'note': {'type': 'string', 'description': 'A few words on what is wrong. Empty when correct.'}},
                            'required': ['box', 'verdict']}},
              'missed_objects': {'type': 'array', 'items': {'type': 'object', 'properties': {
                  'class_name': {'type': 'string'},
                  'where': {'type': 'string', 'description': 'Where in the frame, for example "bottom left, next to box 2".'}},
                  'required': ['class_name', 'where']}},
              'summary': {'type': 'string', 'description': 'One sentence about the frame.'}},
             ['boxes', 'missed_objects', 'summary']),
    ]


def _box_lines(frame, width, height):
    lines = []
    for number, box in enumerate(frame.boxes, start=1):
        x1, y1, x2, y2 = _pixels(box, width, height)
        lines.append(f'Box {number}: {box.class_name}, corners ({x1}, {y1}) to ({x2}, {y2})')
    return lines or ['The annotator drew no box in this frame.']


def first_message(ctx, width, height):
    frame = ctx.frame
    by_id = {box.id: n for n, box in enumerate(frame.boxes, start=1)}
    parts = [f'Class list: {", ".join(ctx.class_names) or "(none)"}.']
    if ctx.rules_text.strip():
        parts.append('Labelling rules of this project:\n' + ctx.rules_text.strip()[:3000])
    parts.append(f'The frame is {width} x {height} pixels.\n' + '\n'.join(_box_lines(frame, width, height)))
    if ctx.doubts:
        lines = []
        for doubt in ctx.doubts:
            number = by_id.get(doubt.get('box'))
            lines.append(f'- {"Box " + str(number) + ": " if number else ""}{doubt["text"]}')
        parts.append('An automatic check that compares neighbouring frames has these doubts. '
                     'They can be wrong. Look at them with care:\n' + '\n'.join(lines))
    parts.append('Check the frame and call submit_verdict.')
    return '\n\n'.join(parts)


# ---------------------------------------------------------------- the tools

def _box_by_number(ctx, value):
    try:
        number = int(value)
    except (TypeError, ValueError):
        return None, None
    if 1 <= number <= len(ctx.frame.boxes):
        return number, ctx.frame.boxes[number - 1]
    return None, None


def run_tool(ctx, name, args):
    """Run one tool. Returns (text answer, picture data url or None, facts for the live view)."""
    frame = ctx.frame
    if name == 'view_neighbor_frame':
        direction = str(args.get('direction', '')).lower()
        other = ctx.previous if direction == 'previous' else ctx.next if direction == 'next' else None
        if other is None:
            return f'There is no {direction or "such"} frame to show.', None, {'direction': direction}
        drawn = draw_frame(ctx.image_path(other), other)
        if drawn is None:
            return 'That frame could not be loaded.', None, {'direction': direction, 'image_id': other.id}
        url, width, height = drawn
        text = (f'The {direction} frame ({width} x {height} pixels) follows in the next message. Its boxes:\n'
                + '\n'.join(_box_lines(other, width, height))
                + '\nThe box numbers of that frame are its own. They do not match the numbers of the frame you check.')
        return text, url, {'direction': direction, 'image_id': other.id, 'filename': other.filename,
                           'boxes': [{'id': b.id, 'class_name': b.class_name, 'corners': b.corners()}
                                     for b in other.boxes]}
    if name == 'zoom_box':
        number, box = _box_by_number(ctx, args.get('box'))
        if box is None:
            return f'There is no box {args.get("box")}.', None, {}
        url = draw_zoom(ctx.image_path(frame), box)
        if url is None:
            return 'The close view could not be made.', None, {'box': number, 'box_id': box.id}
        return (f'A close view of box {number} ({box.class_name}) follows in the next message. '
                f'The thin red line is the box.'), url, {'box': number, 'box_id': box.id}
    if name == 'box_history':
        number, box = _box_by_number(ctx, args.get('box'))
        if box is None:
            return f'There is no box {args.get("box")}.', None, {}
        members = ctx.tracks.get(box.track) or []
        lines = []
        for other_frame, other in members:
            step = other_frame.position - frame.position
            if step == 0 or abs(step) > 3:
                continue
            when = f'{abs(step)} frame{"s" if abs(step) > 1 else ""} {"before" if step < 0 else "after"}'
            lines.append(f'{when}: class {other.class_name}, centre ({other.x:.2f}, {other.y:.2f}), '
                         f'size {other.w:.2f} x {other.h:.2f} (shares of the frame)')
        if not lines:
            return (f'Box {number} has no matching box in the neighbouring frames.', None,
                    {'box': number, 'box_id': box.id})
        here = f'here: class {box.class_name}, centre ({box.x:.2f}, {box.y:.2f}), size {box.w:.2f} x {box.h:.2f}'
        return f'The object of box {number} over time:\n' + '\n'.join([here] + lines), None, {'box': number, 'box_id': box.id}
    if name == 'detector_boxes':
        found = ctx.detector(frame)
        if found is None:
            return 'There is no detector for this batch.', None, {}
        if not found:
            return 'The detector finds nothing in this frame.', None, {'detections': []}
        lines = []
        for item in found:
            x1, y1, x2, y2 = item['corners']
            best, best_iou = None, 0.0
            for number, box in enumerate(frame.boxes, start=1):
                overlap = _corner_iou(box, item['corners'])
                if overlap > best_iou:
                    best, best_iou = number, overlap
            match = f'overlaps box {best}' if best and best_iou >= 0.5 else 'matches no box of the annotator'
            lines.append(f'{item["class_name"]} ({item["confidence"]:.2f}) at shares '
                         f'({x1:.2f}, {y1:.2f}) to ({x2:.2f}, {y2:.2f}): {match}')
        return ('The detector can be wrong too. It finds:\n' + '\n'.join(lines)), None, {'detections': found}
    return f'There is no tool "{name}".', None, {}


def _corner_iou(box, corners):
    from .frames import Box
    x1, y1, x2, y2 = corners
    other = Box(0, -1, '', (x1 + x2) / 2, (y1 + y2) / 2, x2 - x1, y2 - y1)
    return iou(box, other)


# ---------------------------------------------------------------- the agent graph

# The tools that answer with a picture.
PICTURE_TOOLS = ('view_neighbor_frame', 'zoom_box')


class JudgeState(TypedDict, total=False):
    messages: Annotated[list, operator.add]
    # How many times tools were used.
    rounds: int
    # How many model calls were made.
    calls: int
    # How many pictures the tools sent back so far. The model server takes only a few per frame.
    pictures: int
    verdict: Optional[dict]
    error: str
    # True when the model server failed. Then the frame has no verdict at all, good or bad.
    technical: bool


def build_judge_graph(llm, ctx_of):
    """The agent for one frame. ctx_of(config) gives the FrameContext of the running frame."""
    from langchain_core.messages import HumanMessage, ToolMessage
    from langchain_core.runnables import RunnableConfig
    from langgraph.graph import END, START, StateGraph

    tools = tool_schemas()
    max_calls = cfg.TOOL_ROUNDS + 3

    # LangGraph passes the run's config to a node that has a parameter named "config".
    def model(state, config: RunnableConfig):
        ctx = ctx_of(config)
        force = state.get('rounds', 0) >= cfg.TOOL_ROUNDS
        choice = {'type': 'function', 'function': {'name': 'submit_verdict'}} if force else 'auto'
        try:
            reply = llm.bind_tools(tools, tool_choice=choice).invoke(state['messages'])
        except Exception as e:
            ctx.emit('tool', {'name': 'error', 'text': f'{type(e).__name__}: {e}'[:300]})
            return {'error': f'The judge model did not answer ({type(e).__name__}).', 'technical': True}
        return {'messages': [reply], 'calls': state.get('calls', 0) + 1}

    def tools_node(state, config: RunnableConfig):
        ctx = ctx_of(config)
        reply = state['messages'][-1]
        calls = getattr(reply, 'tool_calls', None) or []
        if not calls:
            # Plain text instead of a tool call. Ask again, and count it as a round.
            return {'messages': [HumanMessage('Answer with a tool call. Call submit_verdict now.')],
                    'rounds': state.get('rounds', 0) + 1}
        out, pictures = [], []
        verdict, used_tool = None, False
        # The model may ask for several pictures in one go (zoom into every box). The server
        # refuses a conversation with too many pictures, so there is a budget per frame.
        shown = state.get('pictures', 0)
        for call in calls:
            name, args = call.get('name', ''), call.get('args') or {}
            if name in PICTURE_TOOLS and shown + len(pictures) >= cfg.JUDGE_TOOL_PICTURES:
                used_tool = True
                out.append(ToolMessage('No more pictures can be shown for this frame. Decide with what you have '
                                       'seen. A box you could not look at closely counts as correct.',
                                       tool_call_id=call['id']))
                continue
            if name == 'submit_verdict':
                cleaned, problem = clean_verdict(args, ctx.frame)
                if cleaned is not None:
                    verdict = cleaned
                    out.append(ToolMessage('Verdict saved.', tool_call_id=call['id']))
                else:
                    ctx.emit('tool', {'name': 'submit_verdict', 'args': args, 'text': problem})
                    out.append(ToolMessage(f'{problem} Call submit_verdict again with one entry for every box.',
                                           tool_call_id=call['id']))
                continue
            used_tool = True
            ctx.emit('tool', {'name': name, 'args': args, 'stage': 'start'})
            text, picture, facts = run_tool(ctx, name, args)
            ctx.emit('tool', {'name': name, 'args': args, 'stage': 'done', 'text': text[:600], **facts})
            out.append(ToolMessage(text, tool_call_id=call['id']))
            if picture:
                pictures.append(picture)
        if pictures and verdict is None:
            out.append(HumanMessage(content=[{'type': 'text', 'text': 'Here is what you asked to see.'}]
                                    + [{'type': 'image_url', 'image_url': {'url': url}} for url in pictures]))
        update = {'messages': out, 'verdict': verdict, 'pictures': shown + len(pictures)}
        if used_tool or verdict is None:
            update['rounds'] = state.get('rounds', 0) + 1
        return update

    def after_model(state):
        return END if state.get('error') else 'tools'

    def after_tools(state):
        if state.get('verdict') is not None:
            return END
        return END if state.get('calls', 0) >= max_calls else 'model'

    graph = StateGraph(JudgeState)
    graph.add_node('model', model)
    graph.add_node('tools', tools_node)
    graph.add_edge(START, 'model')
    graph.add_conditional_edges('model', after_model, ['tools', END])
    graph.add_conditional_edges('tools', after_tools, ['model', END])
    return graph.compile()


class Judge:
    """Checks frames with the judge model, several at the same time."""

    def __init__(self, slots=None, llm=None):
        self.slots = slots or cfg.SLOTS_SHARED
        if llm is None:
            from langchain_openai import ChatOpenAI
            llm = ChatOpenAI(base_url=cfg.JUDGE_URL, api_key=cfg.JUDGE_API_KEY, model=cfg.JUDGE_MODEL,
                             temperature=0, max_tokens=1200, timeout=cfg.JUDGE_TIMEOUT, max_retries=1)
        self.llm = llm
        self._contexts = {}
        self.graph = build_judge_graph(llm, lambda run_config: self._contexts[run_config['configurable']['frame']])

    def check(self, ctx):
        """Check one frame.

        Returns {'verdict': dict or None, 'error': str, 'technical': bool, 'trace': [...], 'seconds': float}.
        "technical" is True when the picture or the model server failed, so there is no verdict
        of any kind. Without it, a missing verdict means the model could not make up its mind.
        """
        from langchain_core.messages import HumanMessage, SystemMessage
        started = time.time()
        trace = []
        emit = ctx.emit

        def traced(kind, data):
            if kind == 'tool' and data.get('stage') != 'start':
                trace.append({k: v for k, v in data.items() if k != 'stage'})
            emit(kind, data)

        ctx.emit = traced
        drawn = draw_frame(ctx.image_path(ctx.frame), ctx.frame)
        if drawn is None:
            ctx.emit = emit
            return {'verdict': None, 'error': 'The picture could not be loaded.', 'technical': True,
                    'trace': trace, 'seconds': 0.0}
        url, width, height = drawn
        messages = [
            SystemMessage(SYSTEM.format(rounds=cfg.TOOL_ROUNDS)),
            HumanMessage(content=[{'type': 'text', 'text': first_message(ctx, width, height)},
                                  {'type': 'image_url', 'image_url': {'url': url}}]),
        ]
        self._contexts[ctx.frame.id] = ctx
        try:
            final = self.graph.invoke({'messages': messages, 'rounds': 0, 'calls': 0, 'verdict': None,
                                       'error': '', 'technical': False},
                                      {'configurable': {'frame': ctx.frame.id}, 'recursion_limit': 40})
        except Exception as e:
            final = {'verdict': None, 'error': f'The judge failed ({type(e).__name__}: {e})'[:300], 'technical': True}
        finally:
            self._contexts.pop(ctx.frame.id, None)
            ctx.emit = emit
        verdict = final.get('verdict')
        error = final.get('error') or ('' if verdict is not None else 'The judge model gave no valid verdict.')
        return {'verdict': verdict, 'error': error, 'technical': bool(final.get('technical')) and verdict is None,
                'trace': trace, 'seconds': round(time.time() - started, 2)}

    def check_many(self, contexts, on_start=None, on_done=None):
        """Check many frames, "slots" at the same time. Returns {image id: result}.

        on_start(ctx, slot) is called when a frame's check begins, on_done(ctx, slot, result)
        when it ends. Slot numbers start at 1.
        """
        free = queue.Queue()
        for slot in range(1, self.slots + 1):
            free.put(slot)
        results = {}

        def work(ctx):
            slot = free.get()
            try:
                if on_start:
                    on_start(ctx, slot)
                result = self.check(ctx)
                if on_done:
                    on_done(ctx, slot, result)
                return ctx.frame.id, result
            finally:
                free.put(slot)

        with ThreadPoolExecutor(max_workers=self.slots) as pool:
            for image_id, result in pool.map(work, contexts):
                results[image_id] = result
        return results
