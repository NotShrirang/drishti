"""Plain data and small helpers for the frame graph. Nothing here touches the database."""
import hashlib
import re
from dataclasses import dataclass, field
from typing import List, Optional


@dataclass
class Box:
    """One box, in YOLO form: centre and size as shares of the image (0 to 1)."""
    id: int
    class_id: int
    class_name: str
    x: float
    y: float
    w: float
    h: float
    # The number of its track, set by checks.build_tracks(). None before that.
    track: Optional[int] = None

    @property
    def x1(self):
        return self.x - self.w / 2

    @property
    def y1(self):
        return self.y - self.h / 2

    @property
    def x2(self):
        return self.x + self.w / 2

    @property
    def y2(self):
        return self.y + self.h / 2

    @property
    def area(self):
        return max(0.0, self.w) * max(0.0, self.h)

    def corners(self):
        return [round(self.x1, 4), round(self.y1, 4), round(self.x2, 4), round(self.y2, 4)]


@dataclass
class Frame:
    id: int
    filename: str
    sequence: str
    position: int
    width: int = 0
    height: int = 0
    boxes: List[Box] = field(default_factory=list)
    # The 64-bit picture fingerprint, or None when the picture was not read yet.
    fingerprint: Optional[int] = None
    # True when a person finished this frame (annotated or verified). Only such frames
    # take part in tracks: the boxes of the others are raw model output.
    ready: bool = True
    status: str = ''
    verification_status: str = ''


# ---------------------------------------------------------------- geometry

def iou(a, b):
    """Overlap of two boxes, from 0 (apart) to 1 (the same box)."""
    left, top = max(a.x1, b.x1), max(a.y1, b.y1)
    right, bottom = min(a.x2, b.x2), min(a.y2, b.y2)
    if right <= left or bottom <= top:
        return 0.0
    inter = (right - left) * (bottom - top)
    union = a.area + b.area - inter
    return inter / union if union > 0 else 0.0


def where(box):
    """Words for the place of a box, for people: "top left", "centre", "bottom right"."""
    col = 'left' if box.x < 1 / 3 else ('right' if box.x > 2 / 3 else '')
    row = 'top' if box.y < 1 / 3 else ('bottom' if box.y > 2 / 3 else '')
    if not col and not row:
        return 'centre'
    return f'{row} {col}'.strip()


def boxes_hash(boxes):
    """The same boxes always give the same text. Used to see if boxes changed since a decision."""
    parts = sorted(f'{b.class_id}:{b.x:.4f}:{b.y:.4f}:{b.w:.4f}:{b.h:.4f}' for b in boxes)
    return hashlib.md5('|'.join(parts).encode()).hexdigest()


# ---------------------------------------------------------------- order from filenames

VIDEO_FRAME = re.compile(r'^(?P<stem>.+)_frame_(?P<n>\d+)\.[^.]+$')
LAST_NUMBER = re.compile(r'^(?P<head>.*?)(?P<n>\d+)(?P<tail>\D*)$')
ROBOFLOW = re.compile(r'^(?P<original>.+)_(?:jpg|jpeg|png|bmp|webp)\.rf\.[0-9a-fA-F]{16,}$', re.IGNORECASE)
# The position is stored in a 32-bit column. No real video has more frames than this.
MAX_POSITION = 2_000_000_000


def parse_filename(filename):
    """(sequence name, position) of a file. The position is None when the name has no number.

    Frames cut from a video are named "<video>_frame_000123.jpg", so the video is the
    sequence. For other files the last number in the name is the position, and the rest
    of the name is the sequence: "cam2_0045.jpg" is position 45 of "cam2_".
    """
    match = VIDEO_FRAME.match(filename)
    if match and int(match.group('n')) <= MAX_POSITION:
        return match.group('stem')[:255], int(match.group('n'))
    stem = filename.rsplit('.', 1)[0]
    # A Roboflow export: "0001_jpg.rf.30a0037a10d4c2847541dac7830c4376.jpg" was "0001.jpg".
    # The long code is not a frame number.
    roboflow = ROBOFLOW.match(stem)
    if roboflow:
        stem = roboflow.group('original')
    match = LAST_NUMBER.match(stem)
    # A number too big to be a frame number (a timestamp, a code) gives no order.
    if match and int(match.group('n')) <= MAX_POSITION:
        return (match.group('head') + '#' + match.group('tail'))[:255], int(match.group('n'))
    return '', None


# ---------------------------------------------------------------- picture fingerprint

def fingerprint_of(path):
    """A 64-bit fingerprint of a picture file ("difference hash"). None if it cannot be read.

    The picture is shrunk to 9 x 8 grey pixels. Each bit says if a pixel is brighter than
    the pixel to its right. Small changes in the picture change only a few bits.
    """
    import cv2
    image = cv2.imread(path, cv2.IMREAD_GRAYSCALE)
    if image is None:
        return None
    small = cv2.resize(image, (9, 8), interpolation=cv2.INTER_AREA)
    bits = 0
    for row in range(8):
        for col in range(8):
            bits = (bits << 1) | int(small[row, col] > small[row, col + 1])
    return bits


def fingerprint_text(value):
    return '' if value is None else f'{value:016x}'


def fingerprint_number(text):
    try:
        return int(text, 16) if text else None
    except ValueError:
        return None


def bits_apart(a, b):
    """In how many of the 64 bits two fingerprints differ. None when one is missing."""
    if a is None or b is None:
        return None
    return bin(a ^ b).count('1')
