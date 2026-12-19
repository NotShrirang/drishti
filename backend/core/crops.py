"""Make a classification batch from the boxes of detection batches.

Each box becomes one small image (a "crop"). The crop gets the class of its box. The crops
go into a new batch of a classification project, so they can be reviewed and trained on
like any other classification data.

The boxes come from one of two places:

    annotations   the boxes people drew (or checked) on the images
    model         a detection model runs on the images, and its boxes are used.
                  The source images are not changed.

The "options" of a job:

    {
      "batch_ids": [12, 13],            # the detection batches to read
      "statuses": ["verified"],         # image statuses to use
      "source": "annotations",          # or "model"
      "model_id": 3, "confidence": 0.25,
      "only_without_boxes": true,       # model only: skip images that already have boxes
      "style": "padding",               # see STYLES
      "padding": 0.1,                   # share of the box size added on each side
      "size": 0,                        # square and letterbox: side of the result in pixels. 0 keeps it.
      "min_side": 16,                   # boxes with a shorter side than this (pixels) are left out
      "skip_classes": ["sign_board"],   # class names to leave out
      "label_state": "annotated"        # or "draft": the class is a first draft, the crop is "not started"
    }

The work runs in a thread of the web server, like the other imports. The new batch has the
status "processing" while it runs, and its processing_progress says how far it is.
"""
import os
import re
import threading
import traceback
from concurrent.futures import ThreadPoolExecutor

from django.conf import settings
from django.db import close_old_connections
from django.utils import timezone

from .add_data import _recount
from .classification import COLORS
from .models import Annotation, Batch, ClassLabel, Image, Project, YOLOModel

STYLES = [
    {'key': 'tight', 'label': 'Tight', 'help': 'Exactly the box, nothing around it.'},
    {'key': 'padding', 'label': 'Padding', 'help': 'The box and some of the picture around it.'},
    {'key': 'square', 'label': 'Square',
     'help': 'A square around the box, filled with the real picture around it.'},
    {'key': 'letterbox', 'label': 'Letterbox',
     'help': 'The box in the middle of a square, with grey bars on the short sides. The object keeps its shape.'},
]
STYLE_KEYS = {s['key'] for s in STYLES}
IMAGE_STATUSES = ['verified', 'annotated', 'being_annotated', 'inferred']
LABEL_STATES = ['annotated', 'draft']
GREY = (114, 114, 114)
JPEG_QUALITY = 95
MODEL_BATCH = 16
PROGRESS_EVERY = 50
SAMPLE_COUNT = 8
SAMPLE_SIDE = 256


class CropError(ValueError):
    """The options of a crop job are wrong. The message is shown to the user."""


# ---------------------------------------------------------------- options

def _number(value, name, low, high, default, integer=False):
    if value in (None, ''):
        return default
    try:
        number = int(value) if integer else float(value)
    except (TypeError, ValueError):
        raise CropError(f'"{name}" must be a number.')
    if not low <= number <= high:
        raise CropError(f'"{name}" must be between {low} and {high}.')
    return number


def clean_options(options):
    """Check the options of a job and return them in their full shape. Raises CropError."""
    if not isinstance(options, dict):
        raise CropError('The options are empty.')
    try:
        batch_ids = sorted({int(b) for b in options.get('batch_ids') or []})
    except (TypeError, ValueError):
        raise CropError('"batch_ids" must be a list of batch ids.')
    batches = Batch.objects.filter(pk__in=batch_ids, is_deleted=False, project__task_type='detection')
    batch_ids = sorted(batches.values_list('id', flat=True))
    if not batch_ids:
        raise CropError('Pick at least one detection batch to take the boxes from.')

    statuses = options.get('statuses') or ['verified']
    if not isinstance(statuses, list) or any(s not in IMAGE_STATUSES for s in statuses):
        raise CropError(f'Image statuses must be from: {", ".join(IMAGE_STATUSES)}.')

    source = options.get('source') or 'annotations'
    if source not in ('annotations', 'model'):
        raise CropError('The boxes come from "annotations" or from a "model".')
    model_id = None
    if source == 'model':
        model = YOLOModel.objects.filter(pk=options.get('model_id') or 0, is_active=True, task='detect').first()
        if model is None:
            raise CropError('Pick a model to find the boxes.')
        if not os.path.isfile(model.file_path):
            raise CropError(f'The file of model "{model.name}" is missing on the server.')
        model_id = model.id

    style = options.get('style') or 'padding'
    if style not in STYLE_KEYS:
        raise CropError(f'The crop style must be one of: {", ".join(sorted(STYLE_KEYS))}.')
    label_state = options.get('label_state') or 'annotated'
    if label_state not in LABEL_STATES:
        raise CropError('"label_state" must be "annotated" or "draft".')
    skip = options.get('skip_classes') or []
    if not isinstance(skip, list):
        raise CropError('"skip_classes" must be a list of class names.')

    return {
        'batch_ids': batch_ids,
        'statuses': [s for s in IMAGE_STATUSES if s in statuses],
        'source': source,
        'model_id': model_id,
        'confidence': _number(options.get('confidence'), 'confidence', 0.01, 1, 0.25),
        'only_without_boxes': bool(options.get('only_without_boxes', True)),
        'style': style,
        'padding': 0.0 if style == 'tight' else _number(options.get('padding'), 'padding', 0, 2, 0.1),
        'size': _number(options.get('size'), 'size', 0, 4096, 0, integer=True)
                if style in ('square', 'letterbox') else 0,
        'min_side': _number(options.get('min_side'), 'min_side', 1, 4096, 16, integer=True),
        'skip_classes': sorted({str(name) for name in skip}),
        'label_state': label_state,
    }


# ---------------------------------------------------------------- cutting one box

def region_of(width, height, box, style, padding):
    """The pixel rectangle (x1, y1, x2, y2) to cut for one box. None when the box is empty.

    box: (x_center, y_center, width, height), each from 0 to 1, as the boxes are stored.
    """
    xc, yc, w, h = box
    box_w, box_h = w * width, h * height
    if box_w < 1 or box_h < 1:
        return None
    centre_x, centre_y = xc * width, yc * height
    half_w = box_w / 2 + box_w * padding
    half_h = box_h / 2 + box_h * padding
    if style == 'square':
        # The longer side decides. The square moves back inside the picture when it sticks out.
        half_w = half_h = min(max(half_w, half_h), min(width, height) / 2)
        centre_x = min(max(centre_x, half_w), width - half_w)
        centre_y = min(max(centre_y, half_h), height - half_h)
    x1, y1 = max(0, int(round(centre_x - half_w))), max(0, int(round(centre_y - half_h)))
    x2, y2 = min(width, int(round(centre_x + half_w))), min(height, int(round(centre_y + half_h)))
    if x2 - x1 < 1 or y2 - y1 < 1:
        return None
    return x1, y1, x2, y2


def cut(pixels, box, options):
    """The crop of one box as an image array. None when the box is empty or too small."""
    import cv2
    import numpy as np

    height, width = pixels.shape[:2]
    if min(box[2] * width, box[3] * height) < options['min_side']:
        return None
    region = region_of(width, height, box, options['style'], options['padding'])
    if region is None:
        return None
    x1, y1, x2, y2 = region
    crop = pixels[y1:y2, x1:x2]
    if options['style'] == 'letterbox':
        side = max(crop.shape[:2])
        canvas = np.full((side, side, 3), GREY, dtype=crop.dtype)
        top, left = (side - crop.shape[0]) // 2, (side - crop.shape[1]) // 2
        canvas[top:top + crop.shape[0], left:left + crop.shape[1]] = crop
        crop = canvas
    if options['size'] and options['style'] in ('square', 'letterbox'):
        shrink = max(crop.shape[:2]) > options['size']
        crop = cv2.resize(crop, (options['size'], options['size']),
                          interpolation=cv2.INTER_AREA if shrink else cv2.INTER_LINEAR)
    return crop


def read_pixels(path):
    """An image file as a colour array, or None when it cannot be read."""
    import cv2
    if not path or not os.path.isfile(path):
        return None
    pixels = cv2.imread(path, cv2.IMREAD_COLOR)
    return pixels if pixels is not None and pixels.size else None


# ---------------------------------------------------------------- what a job will read

def source_images(options):
    """The images a job reads, as a queryset."""
    images = Image.objects.filter(
        batch_id__in=options['batch_ids'], is_active=True, status__in=options['statuses'])
    if options['source'] == 'model':
        if options['only_without_boxes']:
            images = images.filter(annotations__isnull=True)
    else:
        images = images.filter(annotations__isnull=False).distinct()
    return images


def preview(options):
    """Counts for the form: the images a job reads, and its boxes per class."""
    from django.db.models import Count

    images = source_images(options)
    result = {'images': images.count(), 'boxes': 0, 'classes': []}
    if options['source'] == 'model':
        model = YOLOModel.objects.get(pk=options['model_id'])
        result['classes'] = [{'name': name, 'boxes': None} for name in model.class_names or []]
        result['boxes'] = None
        return result
    rows = (Annotation.objects
            .filter(image__batch_id__in=options['batch_ids'], image__is_active=True,
                    image__status__in=options['statuses'])
            .values('class_label__name').annotate(n=Count('id')).order_by('-n'))
    skip = set(options['skip_classes'])
    for row in rows:
        name = row['class_label__name']
        result['classes'].append({'name': name, 'boxes': row['n'], 'skipped': name in skip})
        if name not in skip:
            result['boxes'] += row['n']
    return result


def samples(options, count=SAMPLE_COUNT):
    """A few crops made with these options, as JPEG bytes with their class name.

    Only for boxes from annotations: running a model for a preview would be too slow.
    """
    import cv2

    skip = set(options['skip_classes'])
    boxes = (Annotation.objects
             .filter(image__batch_id__in=options['batch_ids'], image__is_active=True,
                     image__status__in=options['statuses'])
             .exclude(class_label__name__in=skip)
             .select_related('image', 'class_label').order_by('?')[:count * 4])
    result = []
    for box in boxes:
        pixels = read_pixels(box.image.file_path)
        if pixels is None:
            continue
        crop = cut(pixels, (box.x_center, box.y_center, box.width, box.height), options)
        if crop is None:
            continue
        # The form shows them small, so a big crop is sent small. The real size is still reported.
        small, longest = crop, max(crop.shape[:2])
        if longest > SAMPLE_SIDE:
            scale = SAMPLE_SIDE / longest
            small = cv2.resize(crop, (max(1, round(crop.shape[1] * scale)), max(1, round(crop.shape[0] * scale))),
                               interpolation=cv2.INTER_AREA)
        ok, encoded = cv2.imencode('.jpg', small, [cv2.IMWRITE_JPEG_QUALITY, 85])
        if ok:
            result.append({'class': box.class_label.name, 'width': int(crop.shape[1]),
                           'height': int(crop.shape[0]), 'jpeg': encoded.tobytes()})
        if len(result) == count:
            break
    return result


# ---------------------------------------------------------------- the job

def target_project(project_id, new_name, user):
    """The classification project the new batch goes into. A new one when a name is given."""
    if project_id:
        project = Project.objects.filter(pk=project_id, is_deleted=False).first()
        if project is None:
            raise CropError('The project to save the crops in was not found.')
        if project.task_type != 'classification':
            raise CropError(f'"{project.name}" is not a classification project.')
        return project
    name = (new_name or '').strip()
    if not name:
        raise CropError('Give the new project a name, or pick a classification project.')
    if Project.objects.filter(name__iexact=name, is_deleted=False).exists():
        raise CropError(f'A project named "{name}" already exists.')
    return Project.objects.create(name=name, task_type='classification', created_by=user,
                                  description='Crops of boxes from detection batches.')


def start(options, project, batch_name, user):
    """Create the batch for the crops and start the work. Returns the batch."""
    name = (batch_name or '').strip()
    if not name:
        raise CropError('Give the new batch a name.')
    if Batch.objects.filter(project=project, name__iexact=name, is_deleted=False).exists():
        raise CropError(f'"{project.name}" already has a batch named "{name}".')
    batch = Batch.objects.create(
        name=name, project=project, gdrive_link='', gdrive_id='', local_path='',
        status='processing', progress_message='Starting to cut the boxes...',
        downloaded_by=user,
        processing_progress={'stage': 'cropping', 'crop_options': options, 'crops_done': 0,
                             'images_done': 0, 'started_at': timezone.now().isoformat()},
    )
    folder = os.path.join(settings.MEDIA_ROOT, 'batches', str(batch.id), 'files')
    os.makedirs(folder, exist_ok=True)
    Batch.objects.filter(pk=batch.pk).update(local_path=folder)
    thread = threading.Thread(target=_work, args=(batch.id, options, user.id), name=f'crops-{batch.id}')
    thread.daemon = True
    thread.start()
    return batch


def _work(batch_id, options, user_id):
    close_old_connections()
    try:
        run(batch_id, options, user_id)
    except Exception as e:
        traceback.print_exc()
        Batch.objects.filter(pk=batch_id).update(
            status='failed', error_message=f'{type(e).__name__}: {e}'[:2000],
            progress_message='Cutting the boxes failed.')
    finally:
        close_old_connections()


def _safe(text):
    return re.sub(r'[^A-Za-z0-9._-]+', '_', text).strip('_')[:80] or 'image'


class _Labels:
    """The classes of the new batch, made when their first crop comes."""

    def __init__(self, batch):
        self.batch = batch
        self.by_name = {}

    def get(self, name):
        if name not in self.by_name:
            position = len(self.by_name)
            self.by_name[name] = ClassLabel.objects.create(
                batch=self.batch, class_id=position, name=name, color=COLORS[position % len(COLORS)])
        return self.by_name[name]


def _model_boxes(model, device, max_batch, paths, confidence):
    """The boxes a model finds on some image files: one list of (class name, box) per file."""
    names = model.names if hasattr(model, 'names') else {}
    step = max_batch or len(paths)
    found = []
    for start_at in range(0, len(paths), step):
        results = model(paths[start_at:start_at + step], conf=confidence, verbose=False, device=device)
        for result in results:
            boxes = []
            if result.boxes is not None:
                for box in result.boxes:
                    class_id = int(box.cls[0])
                    boxes.append((str(names.get(class_id, f'class_{class_id}')),
                                  tuple(box.xywhn[0].tolist())))
            found.append(boxes)
    return found


def run(batch_id, options, user_id):
    """Cut every box of the job and save the crops as images of the batch."""
    import cv2

    batch = Batch.objects.get(pk=batch_id)
    folder = batch.local_path
    labels = _Labels(batch)
    skip = set(options['skip_classes'])
    now = timezone.now()
    annotated = options['label_state'] == 'annotated'
    counts = {'crops': 0, 'images': 0, 'missing': 0, 'too_small': 0}

    rows = list(source_images(options).order_by('id').values_list('id', 'filename', 'file_path'))
    total = len(rows)

    model = device = max_batch = None
    if options['source'] == 'model':
        from .utils import load_yolo
        model, device, max_batch = load_yolo(YOLOModel.objects.get(pk=options['model_id']).file_path)

    def progress(message=None):
        state = dict(Batch.objects.values_list('processing_progress', flat=True).get(pk=batch_id) or {})
        state.update(crops_done=counts['crops'], images_done=counts['images'], images_total=total,
                     missing_files=counts['missing'], too_small=counts['too_small'])
        Batch.objects.filter(pk=batch_id).update(
            processing_progress=state, total_images=counts['crops'],
            progress_message=message or f"{counts['images']} of {total} images read, {counts['crops']} crops made")

    def crops_of(row, boxes):
        """Write the crops of one image. Returns what the new Image rows need."""
        image_id, filename, file_path = row
        pixels = read_pixels(file_path)
        if pixels is None:
            return None
        stem = _safe(os.path.splitext(os.path.basename(filename))[0])
        made = []
        for position, (name, box) in enumerate(boxes):
            if name in skip:
                continue
            crop = cut(pixels, box, options)
            if crop is None:
                made.append(None)
                continue
            # The source image id and the box number are in the name, so a crop can be traced back.
            crop_name = f'{stem}__{image_id}_{position}.jpg'
            path = os.path.join(folder, crop_name)
            if cv2.imwrite(path, crop, [cv2.IMWRITE_JPEG_QUALITY, JPEG_QUALITY]):
                made.append((crop_name, path, int(crop.shape[1]), int(crop.shape[0]), name))
        return made

    def save(chunk, boxes_per_image):
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(lambda pair: crops_of(*pair), zip(chunk, boxes_per_image)))
        new = []
        for made in results:
            counts['images'] += 1
            if made is None:
                counts['missing'] += 1
                continue
            for item in made:
                if item is None:
                    counts['too_small'] += 1
                    continue
                crop_name, path, width, height, name = item
                new.append(Image(
                    batch=batch, filename=crop_name, file_path=path, width=width, height=height,
                    class_label=labels.get(name),
                    status='annotated' if annotated else 'inferred',
                    annotated_by_id=user_id if annotated else None,
                    annotated_at=now if annotated else None,
                ))
        Image.objects.bulk_create(new, batch_size=1000)
        counts['crops'] += len(new)
        progress()

    for start_at in range(0, total, PROGRESS_EVERY):
        chunk = rows[start_at:start_at + PROGRESS_EVERY]
        if model is not None:
            boxes_per_image = []
            for at in range(0, len(chunk), MODEL_BATCH):
                part = chunk[at:at + MODEL_BATCH]
                readable = [row for row in part if row[2] and os.path.isfile(row[2])]
                found = iter(_model_boxes(model, device, max_batch, [row[2] for row in readable],
                                          options['confidence']) if readable else [])
                boxes_per_image += [next(found) if row in readable else [] for row in part]
        else:
            per_image = {}
            boxes = (Annotation.objects.filter(image_id__in=[row[0] for row in chunk]).order_by('id')
                     .values_list('image_id', 'class_label__name', 'x_center', 'y_center', 'width', 'height'))
            for image_id, name, xc, yc, w, h in boxes:
                per_image.setdefault(image_id, []).append((name, (xc, yc, w, h)))
            boxes_per_image = [per_image.get(row[0], []) for row in chunk]
        save(chunk, boxes_per_image)

    batch.refresh_from_db()
    _recount(batch)
    state = dict(batch.processing_progress or {})
    state.update(stage='done', finished_at=timezone.now().isoformat(), crops_done=counts['crops'],
                 images_done=counts['images'], images_total=total,
                 missing_files=counts['missing'], too_small=counts['too_small'])
    batch.processing_progress = state
    batch.status = 'ready' if counts['crops'] else 'failed'
    batch.error_message = '' if counts['crops'] else (
        'No crop was made. Check the picked batches, the image statuses and the smallest box size.')
    batch.progress_message = f"{counts['crops']} crops made from {counts['images']} images"
    batch.save(update_fields=['processing_progress', 'status', 'error_message', 'progress_message',
                              'total_images', 'annotated_images', 'verified_images'])
