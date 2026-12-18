"""The checks that need no model, and the final decision. Nothing here touches the database.

An "issue" is a dict:
    {'code': ..., 'frame': image id, 'box': box id or None, 'text': a sentence for people,
     'region': [x1, y1, x2, y2] as shares of the image, or None}

Rule issues are certain mistakes. Track issues are doubts: the judge model looks at them.
"""
import math

from . import config
from .frames import bits_apart, iou, where


def _issue(code, frame, text, box=None, region=None):
    return {'code': code, 'frame': frame.id, 'box': box.id if box else None, 'text': text,
            'region': region if region is not None else (box.corners() if box else None)}


def _name(box):
    return f"The '{box.class_name}' box at the {where(box)}"


# ---------------------------------------------------------------- rule checks

def rule_issues(frame, known_class_ids):
    """Mistakes that are certain without looking at the picture."""
    issues = []
    edge = 0.005
    for box in frame.boxes:
        if box.class_id not in known_class_ids:
            issues.append(_issue('unknown_class', frame, f'{_name(box)} has a class that is not in this batch.', box))
        too_small = box.w <= 0 or box.h <= 0
        if not too_small and frame.width and frame.height:
            too_small = (box.w * frame.width < config.MIN_BOX_PIXELS
                         or box.h * frame.height < config.MIN_BOX_PIXELS)
        if too_small:
            issues.append(_issue('zero_size', frame, f'{_name(box)} is too small to be a real box.', box))
            continue
        if box.x1 < -edge or box.y1 < -edge or box.x2 > 1 + edge or box.y2 > 1 + edge:
            issues.append(_issue('out_of_image', frame, f'{_name(box)} goes outside the image.', box))
    for i, a in enumerate(frame.boxes):
        for b in frame.boxes[i + 1:]:
            if a.class_id == b.class_id and a.area > 0 and b.area > 0 and iou(a, b) >= config.DUPLICATE_IOU:
                issues.append(_issue('duplicate', frame, f'{_name(b)} is drawn twice.', b))
    return issues


# ---------------------------------------------------------------- tracks

def _linkable(a, b, gap):
    """Can a track go from frame a to frame b? They must be "gap" steps apart in one scene."""
    if not (a.ready and b.ready) or a.sequence != b.sequence or b.position - a.position != gap:
        return False
    apart = bits_apart(a.fingerprint, b.fingerprint)
    return apart is None or apart <= config.SCENE_CUT_BITS


def _match_score(a, b):
    """How sure it is that boxes a and b (in two frames) are the same object. 0 = not."""
    if a.area <= 0 or b.area <= 0:
        return 0.0
    overlap = iou(a, b)
    if overlap >= config.TRACK_IOU:
        score = overlap
    else:
        size = (math.hypot(a.w, a.h) + math.hypot(b.w, b.h)) / 2
        moved = math.hypot(a.x - b.x, a.y - b.y)
        ratio = max(a.area, b.area) / min(a.area, b.area)
        if moved > config.TRACK_MOVE * size or ratio > config.TRACK_SIZE_RATIO:
            return 0.0
        score = 0.15 * (1 - moved / (config.TRACK_MOVE * size))
    # The same class is a small plus. A different class can still match: that is how a
    # class mistake on one frame is found.
    return score + (0.05 if a.class_id == b.class_id else 0.0)


def match_boxes(old, new):
    """Pairs (old box, new box) of the same objects. Best pairs first, each box used once."""
    scored = []
    for a in old:
        for b in new:
            score = _match_score(a, b)
            if score > 0:
                scored.append((score, a.id, b.id, a, b))
    scored.sort(key=lambda s: (-s[0], s[1], s[2]))
    used_old, used_new, pairs = set(), set(), []
    for _, _, _, a, b in scored:
        if a.id in used_old or b.id in used_new:
            continue
        used_old.add(a.id)
        used_new.add(b.id)
        pairs.append((a, b))
    return pairs


def build_tracks(frames):
    """Give every box of the ready frames a track number, and list what looks wrong.

    "frames" are the frames of one sequence, in order. Returns (tracks, issues):
    tracks is {track number: [(frame, box), ...]} and issues is {image id: [issue, ...]}.
    """
    for frame in frames:
        for box in frame.boxes:
            box.track = None
    tracks = {}
    issues = {}
    next_track = 1
    # Boxes of a frame that no box of the next frame continued.
    open_ends = {}

    def add(frame, issue):
        issues.setdefault(frame.id, []).append(issue)

    for i, frame in enumerate(frames):
        if not frame.ready:
            continue
        before = frames[i - 1] if i >= 1 else None
        if before is not None and _linkable(before, frame, 1):
            pairs = match_boxes(before.boxes, frame.boxes)
            for a, b in pairs:
                b.track = a.track
                tracks[a.track].append((frame, b))
            continued = {a.id for a, _ in pairs}
            open_ends[before.id] = [a for a in before.boxes if a.id not in continued]
        # A box with no partner in the frame before may be an object that the frame before
        # missed: look one more frame back.
        two_back = frames[i - 2] if i >= 2 else None
        if two_back is not None and before is not None and before.ready \
                and _linkable(two_back, before, 1) and _linkable(before, frame, 1):
            fresh = [b for b in frame.boxes if b.track is None]
            for a, b in match_boxes(open_ends.get(two_back.id, []), fresh):
                b.track = a.track
                tracks[a.track].append((frame, b))
                region = [round((a.x1 + b.x1) / 2, 4), round((a.y1 + b.y1) / 2, 4),
                          round((a.x2 + b.x2) / 2, 4), round((a.y2 + b.y2) / 2, 4)]
                add(before, _issue(
                    'missing_box', before,
                    f"An object labelled '{a.class_name}' has a box in the frame before and in the "
                    f"frame after, but no box here. Look at the {where(_Middle(a, b))}.", region=region))
        for box in frame.boxes:
            if box.track is None:
                box.track = next_track
                tracks[next_track] = [(frame, box)]
                next_track += 1

    by_position = {f.position: f for f in frames}
    for members in tracks.values():
        _class_issues(members, add)
        _motion_issues(members, add)
        if len(members) == 1:
            frame, box = members[0]
            before, after = by_position.get(frame.position - 1), by_position.get(frame.position + 1)
            if before is not None and after is not None \
                    and _linkable(before, frame, 1) and _linkable(frame, after, 1):
                add(frame, _issue('lone_box', frame,
                                  f'{_name(box)} has no matching box in the frame before or the frame after.', box))
    return tracks, issues


class _Middle:
    """The point between two boxes, only to describe where it is."""
    def __init__(self, a, b):
        self.x, self.y = (a.x + b.x) / 2, (a.y + b.y) / 2


def _class_issues(members, add):
    """One object should keep one class over its track."""
    counts = {}
    for _, box in members:
        counts[box.class_id] = counts.get(box.class_id, 0) + 1
    if len(counts) < 2:
        return
    names = {box.class_id: box.class_name for _, box in members}
    top_id, top = max(counts.items(), key=lambda item: item[1])
    if len(members) >= 3 and top * 2 > len(members):
        for frame, box in members:
            if box.class_id != top_id:
                add(frame, _issue(
                    'class_flip', frame,
                    f"{_name(box)} is the same object that is labelled '{names[top_id]}' in {top} other frames.", box))
        return
    # No clear winner (for example one frame says "car", the other "truck"): doubt them all.
    for frame, box in members:
        others = ', '.join(f"'{names[c]}'" for c in sorted(counts) if c != box.class_id)
        add(frame, _issue('class_flip', frame,
                          f'{_name(box)} is the same object that is labelled {others} in a neighbouring frame.', box))


def _motion_issues(members, add):
    """An object moves smoothly. A box that jumps back, or changes size a lot for one frame, is a doubt."""
    for (fa, a), (fb, b), (fc, c) in zip(members, members[1:], members[2:]):
        if fb.position - fa.position != 1 or fc.position - fb.position != 1:
            continue
        size = math.hypot(b.w, b.h)
        v1 = (b.x - a.x, b.y - a.y)
        v2 = (c.x - b.x, c.y - b.y)
        n1, n2 = math.hypot(*v1), math.hypot(*v2)
        if n1 > 0.5 * size and n2 > 0.5 * size:
            cosine = (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2)
            # The direct way from a to c is short, but b is far away from it.
            if cosine < -0.5 and math.hypot(c.x - a.x, c.y - a.y) < 0.5 * max(n1, n2):
                add(fb, _issue('jump', fb,
                               f'{_name(b)} jumps away from where the object is in the frame before and after.', b))
                continue
        if a.area > 0 and b.area > 0 and c.area > 0:
            big = b.area / a.area >= 3 and b.area / c.area >= 3
            small = a.area / b.area >= 3 and c.area / b.area >= 3
            if big or small:
                add(fb, _issue('size_jump', fb,
                               f'{_name(b)} is much {"bigger" if big else "smaller"} than the same object '
                               f'in the frame before and after.', b))


# ---------------------------------------------------------------- similar frames

def looks_same(frame, key):
    """True when "frame" shows the same picture with the same boxes as the checked frame "key"."""
    apart = bits_apart(frame.fingerprint, key.fingerprint)
    if apart is None or apart > config.SIMILAR_BITS:
        return False
    if len(frame.boxes) != len(key.boxes):
        return False
    left = list(key.boxes)
    for box in frame.boxes:
        best = max(left, key=lambda other: iou(box, other), default=None)
        if best is None or best.class_id != box.class_id or iou(box, best) < config.SIMILAR_IOU:
            return False
        left.remove(best)
    return True


# ---------------------------------------------------------------- judge verdict

BOX_VERDICTS = ('correct', 'wrong_class', 'bad_box', 'not_an_object')
BOX_VERDICT_WORDS = {
    'wrong_class': 'has the wrong class',
    'bad_box': 'does not fit the object (too big, too small or shifted)',
    'not_an_object': 'has no object of this class inside',
}


def clean_verdict(raw, frame):
    """Check what the judge model sent. Returns (verdict dict, '') or (None, what is wrong).

    A valid verdict names every box of the frame exactly once.
    """
    if not isinstance(raw, dict):
        return None, 'The verdict is not an object.'
    numbers = {n: box for n, box in enumerate(frame.boxes, start=1)}
    seen = {}
    for item in raw.get('boxes') or []:
        if not isinstance(item, dict):
            return None, 'A box entry is not an object.'
        try:
            number = int(item.get('box'))
        except (TypeError, ValueError):
            return None, 'A box entry has no box number.'
        if number not in numbers:
            return None, f'There is no box {number} in this frame.'
        verdict = str(item.get('verdict', '')).strip().lower()
        if verdict not in BOX_VERDICTS:
            return None, f'"{verdict}" is not one of: {", ".join(BOX_VERDICTS)}.'
        seen[number] = {'box': number, 'box_id': numbers[number].id, 'verdict': verdict,
                        'note': str(item.get('note') or '')[:300],
                        'suggested_class': str(item.get('suggested_class') or '')[:100]}
    missing = sorted(set(numbers) - set(seen))
    if missing:
        return None, f'No verdict for box {", ".join(str(n) for n in missing)}.'
    missed = []
    for item in raw.get('missed_objects') or []:
        if isinstance(item, dict) and (item.get('class_name') or item.get('where')):
            missed.append({'class_name': str(item.get('class_name') or '')[:100],
                           'where': str(item.get('where') or '')[:200]})
    return {'boxes': [seen[n] for n in sorted(seen)], 'missed_objects': missed,
            'summary': str(raw.get('summary') or '')[:500]}, ''


def judge_reason(verdict, frame):
    """The mistakes the judge found, as sentences for the annotator. '' when it found none."""
    by_id = {box.id: box for box in frame.boxes}
    lines = []
    for item in verdict['boxes']:
        if item['verdict'] == 'correct':
            continue
        line = f"{_name(by_id[item['box_id']])} {BOX_VERDICT_WORDS[item['verdict']]}"
        if item['verdict'] == 'wrong_class' and item['suggested_class']:
            line += f". It looks like '{item['suggested_class']}'"
        if item['note']:
            line += f' ({item["note"]})'
        lines.append(line + '.')
    for item in verdict['missed_objects']:
        what = f"a '{item['class_name']}'" if item['class_name'] else 'an object'
        lines.append(f"Missing box: {what}{' at ' + item['where'] if item['where'] else ''}.")
    return ' '.join(lines)


# ---------------------------------------------------------------- the decision

def decide(frame, rules, doubts, judge=None, judge_error='', copied=None):
    """The verdict for one frame. Returns (verdict, source, reason).

    rules:       certain mistakes from rule_issues()
    doubts:      track issues from build_tracks()
    judge:       the cleaned verdict of the judge model, or None when it gave none
    judge_error: why there is no judge verdict
    copied:      (verdict, key frame name) when the frame looks the same as a checked frame
    """
    if rules:
        return 'flagged', 'rules', ' '.join(issue['text'] for issue in rules)
    if copied:
        verdict, key_name = copied
        if verdict == 'verified':
            return 'verified', 'similarity', f'Looks the same as {key_name}, which is verified.'
        return 'flagged', 'similarity', f'Same problem as {key_name}.'
    doubt_text = ' '.join(issue['text'] for issue in doubts)
    if judge is None:
        reason = 'Please recheck. ' + (doubt_text or '')
        return 'unsure', 'tracks' if doubts else 'judge', (reason + ' ' + judge_error).strip()
    found = judge_reason(judge, frame)
    if found:
        return 'flagged', 'judge', found
    if doubts and config.TRACK_DOUBT_POLICY != 'trust_judge':
        return 'unsure', 'tracks', 'Please recheck. ' + doubt_text
    return 'verified', 'judge', judge.get('summary', '')
