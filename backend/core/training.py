"""Model training: the shared logic of the web API, the trainer and the run process.

A TrainingJob is a saved recipe. A TrainingRun is one execution of it.

The "config" of a job or run:

    {
      "data": {
        "project_ids": [3],              # all batches of these projects
        "batch_ids": [12, 13],           # and these single batches
        "statuses": ["verified"],        # image statuses to use
        "split": {"mode": "ratio", "val_ratio": 0.1, "seed": 0},
                 # or {"mode": "batch", "val_batch_ids": [13]}
        "class_map": {"car": "vehicle", "truck": "vehicle", "sign": null},
                 # source class name -> name in the model. null drops the class.
                 # A class that is not listed keeps its name.
        "batch_rules": {"12": {"share": 0.5, "class_map": {"car": "vehicle", "sign": null}}},
                 # Per batch: "share" is the part of its images to use (0.5 = half, always the
                 # same half). Its "class_map" wins over the one above for that batch.
        "include_empty": true,           # keep images with no boxes, as background
        "reuse_run": null                # run id: use the data snapshot of that run again
      },
      "model": {"base": "yolo11m.pt"},   # a model name, "model:<id>" (Models page) or "run:<id>" (best weights of a run)
      "params": {"epochs": 100, ...},    # the parameters of PARAMS below
      "extra": {"copy_paste": 0.1}       # any other training argument of ultralytics
    }

Files of a run, under settings.TRAINING_DIR/runs/<run id>/:

    dataset/        the data snapshot: links to the images, label files, data.yaml, manifest.json
    train.log       everything the run printed
    train/          what ultralytics writes: weights/best.pt, weights/last.pt, results.csv, plots
"""
import csv
import hashlib
import importlib.util
import json
import os
import re
import shutil
import subprocess
import zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from django.conf import settings
from django.utils import timezone

from .models import Annotation, Batch, ClassLabel, Image, TrainingMetric, TrainingRun, YOLOModel

TRAINER_ROLES = {'super_admin', 'ml_engineer'}

TEMPLATES = [
    {'key': 'yolo_detect', 'label': 'YOLO object detection',
     'description': 'Trains a YOLO model on the boxes of detection projects.'},
]

BASE_MODELS = [
    'yolo11n.pt', 'yolo11s.pt', 'yolo11m.pt', 'yolo11l.pt', 'yolo11x.pt',
    'yolo26n.pt', 'yolo26s.pt', 'yolo26m.pt', 'yolo26l.pt', 'yolo26x.pt',
    'yolov8n.pt', 'yolov8s.pt', 'yolov8m.pt', 'yolov8l.pt', 'yolov8x.pt',
]

IMAGE_STATUSES = ['verified', 'annotated', 'being_annotated', 'inferred']

# The parameters the form shows. Any other ultralytics argument goes into "extra".
# type: int, float, bool, choice, text.
PARAMS = [
    {'key': 'epochs', 'label': 'Epochs', 'type': 'int', 'default': 100, 'min': 1, 'group': 'Basics',
     'help': 'How many times the model sees the whole training set.'},
    {'key': 'imgsz', 'label': 'Image size', 'type': 'int', 'default': 640, 'min': 32, 'group': 'Basics',
     'help': 'Images are resized so the long side is this many pixels.'},
    {'key': 'batch', 'label': 'Batch size', 'type': 'int', 'default': 16, 'min': -1, 'group': 'Basics',
     'help': 'Images per step, for all GPUs together. -1 picks the largest that fits (1 GPU only).'},
    {'key': 'patience', 'label': 'Patience', 'type': 'int', 'default': 100, 'min': 0, 'group': 'Basics',
     'help': 'Stop early after this many epochs with no better result. 0 never stops early.'},
    {'key': 'workers', 'label': 'Data workers', 'type': 'int', 'default': 8, 'min': 0, 'group': 'Basics',
     'help': 'Processes that load images, per GPU.'},
    {'key': 'cache', 'label': 'Cache images', 'type': 'choice', 'default': 'no',
     'choices': ['no', 'ram', 'disk'], 'group': 'Basics',
     'help': 'Keep decoded images in RAM or on disk. Faster epochs, more memory.'},
    {'key': 'save_period', 'label': 'Save every N epochs', 'type': 'int', 'default': -1, 'min': -1, 'group': 'Basics',
     'help': 'Also keep a checkpoint every N epochs. -1 keeps only the best and the last.'},
    {'key': 'seed', 'label': 'Seed', 'type': 'int', 'default': 0, 'min': 0, 'group': 'Basics',
     'help': 'The same seed and data give the same run.'},

    {'key': 'optimizer', 'label': 'Optimizer', 'type': 'choice', 'default': 'auto',
     'choices': ['auto', 'SGD', 'Adam', 'AdamW', 'NAdam', 'RAdam', 'RMSProp'], 'group': 'Optimizer',
     'help': 'auto picks the optimizer and the learning rate from the size of the run.'},
    {'key': 'lr0', 'label': 'Start learning rate', 'type': 'float', 'default': 0.01, 'min': 0, 'group': 'Optimizer',
     'help': 'Not used when the optimizer is auto.'},
    {'key': 'lrf', 'label': 'End learning rate factor', 'type': 'float', 'default': 0.01, 'min': 0, 'group': 'Optimizer',
     'help': 'The last learning rate is the start rate times this.'},
    {'key': 'momentum', 'label': 'Momentum', 'type': 'float', 'default': 0.937, 'min': 0, 'max': 1, 'group': 'Optimizer'},
    {'key': 'weight_decay', 'label': 'Weight decay', 'type': 'float', 'default': 0.0005, 'min': 0, 'group': 'Optimizer'},
    {'key': 'warmup_epochs', 'label': 'Warmup epochs', 'type': 'float', 'default': 3.0, 'min': 0, 'group': 'Optimizer'},
    {'key': 'cos_lr', 'label': 'Cosine learning rate', 'type': 'bool', 'default': False, 'group': 'Optimizer'},
    {'key': 'amp', 'label': 'Mixed precision', 'type': 'bool', 'default': True, 'group': 'Optimizer',
     'help': 'Faster and uses less GPU memory. Turn off if the loss becomes NaN.'},
    {'key': 'freeze', 'label': 'Freeze first N layers', 'type': 'int', 'default': 0, 'min': 0, 'group': 'Optimizer',
     'help': '0 trains every layer. 10 freezes the backbone.'},

    {'key': 'mosaic', 'label': 'Mosaic', 'type': 'float', 'default': 1.0, 'min': 0, 'max': 1, 'group': 'Augmentation',
     'help': 'Chance to join 4 images into one.'},
    {'key': 'close_mosaic', 'label': 'No mosaic in the last N epochs', 'type': 'int', 'default': 10, 'min': 0, 'group': 'Augmentation'},
    {'key': 'mixup', 'label': 'Mixup', 'type': 'float', 'default': 0.0, 'min': 0, 'max': 1, 'group': 'Augmentation'},
    {'key': 'fliplr', 'label': 'Flip left-right', 'type': 'float', 'default': 0.5, 'min': 0, 'max': 1, 'group': 'Augmentation'},
    {'key': 'flipud', 'label': 'Flip up-down', 'type': 'float', 'default': 0.0, 'min': 0, 'max': 1, 'group': 'Augmentation'},
    {'key': 'degrees', 'label': 'Rotate (degrees)', 'type': 'float', 'default': 0.0, 'min': 0, 'max': 180, 'group': 'Augmentation'},
    {'key': 'translate', 'label': 'Shift', 'type': 'float', 'default': 0.1, 'min': 0, 'max': 1, 'group': 'Augmentation'},
    {'key': 'scale', 'label': 'Zoom', 'type': 'float', 'default': 0.5, 'min': 0, 'max': 1, 'group': 'Augmentation'},
    {'key': 'hsv_h', 'label': 'Hue', 'type': 'float', 'default': 0.015, 'min': 0, 'max': 1, 'group': 'Augmentation'},
    {'key': 'hsv_s', 'label': 'Saturation', 'type': 'float', 'default': 0.7, 'min': 0, 'max': 1, 'group': 'Augmentation'},
    {'key': 'hsv_v', 'label': 'Brightness', 'type': 'float', 'default': 0.4, 'min': 0, 'max': 1, 'group': 'Augmentation'},
]
PARAM_KEYS = {p['key'] for p in PARAMS}

# Arguments the trainer sets itself. They are refused in "extra".
RESERVED = {'data', 'project', 'name', 'device', 'resume', 'model', 'exist_ok', 'task', 'mode'}

IMAGE_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.bmp', '.webp', '.tif', '.tiff'}


class ConfigError(ValueError):
    """The config of a job or run is wrong. The message is shown to the user."""


# ---------------------------------------------------------------- paths

def training_dir():
    return Path(settings.TRAINING_DIR)


def run_dir_of(run_id):
    return training_dir() / 'runs' / str(run_id)


def weights_dir():
    return training_dir() / 'weights'


def heartbeat_path():
    return training_dir() / 'trainer.json'


# ---------------------------------------------------------------- config

def default_config():
    return {
        'data': {
            'project_ids': [], 'batch_ids': [], 'statuses': ['verified'],
            'split': {'mode': 'ratio', 'val_ratio': 0.1, 'seed': 0},
            'class_map': {}, 'batch_rules': {}, 'include_empty': True, 'reuse_run': None,
        },
        'model': {'base': 'yolo11m.pt'},
        'params': {p['key']: p['default'] for p in PARAMS},
        'extra': {},
    }


def _ultralytics_keys():
    """The names of every training argument of the installed ultralytics, or None.

    Reads its default.yaml without importing the package, because the import takes seconds.
    """
    try:
        import yaml
        spec = importlib.util.find_spec('ultralytics')
        path = Path(spec.submodule_search_locations[0]) / 'cfg' / 'default.yaml'
        with open(path) as f:
            return set(yaml.safe_load(f).keys())
    except Exception:
        return None


def _int_list(value, name):
    if value in (None, ''):
        return []
    if not isinstance(value, list):
        raise ConfigError(f'"{name}" must be a list of ids.')
    try:
        return sorted({int(v) for v in value})
    except (TypeError, ValueError):
        raise ConfigError(f'"{name}" must be a list of ids.')


def _clean_param(spec, value):
    label = spec['label']
    kind = spec['type']
    if value in (None, ''):
        return spec['default']
    if kind == 'bool':
        if isinstance(value, bool):
            return value
        if str(value).lower() in ('true', '1', 'yes'):
            return True
        if str(value).lower() in ('false', '0', 'no'):
            return False
        raise ConfigError(f'{label}: must be on or off.')
    if kind == 'choice':
        if value not in spec['choices']:
            raise ConfigError(f'{label}: must be one of {", ".join(spec["choices"])}.')
        return value
    if kind in ('int', 'float'):
        try:
            number = float(value)
            if kind == 'int':
                if number != int(number):
                    raise ValueError
                number = int(number)
        except (TypeError, ValueError):
            raise ConfigError(f'{label}: must be a {"whole " if kind == "int" else ""}number.')
        if 'min' in spec and number < spec['min']:
            raise ConfigError(f'{label}: must be {spec["min"]} or more.')
        if 'max' in spec and number > spec['max']:
            raise ConfigError(f'{label}: must be {spec["max"]} or less.')
        return number
    return str(value)


def clean_extra(extra):
    """"extra" as a dict. Accepts a dict or YAML / JSON text."""
    if extra in (None, '', {}):
        return {}
    if isinstance(extra, str):
        import yaml
        try:
            extra = yaml.safe_load(extra)
        except yaml.YAMLError as e:
            raise ConfigError(f'Extra arguments: this is not valid YAML. {str(e).splitlines()[0]}')
        if extra is None:
            return {}
    if not isinstance(extra, dict):
        raise ConfigError('Extra arguments: write one "name: value" per line.')
    known = _ultralytics_keys()
    cleaned = {}
    for key, value in extra.items():
        key = str(key)
        if key in RESERVED:
            raise ConfigError(f'Extra arguments: "{key}" is set by Drishti and cannot be changed here.')
        if key in PARAM_KEYS:
            raise ConfigError(f'Extra arguments: "{key}" has its own field in the form. Change it there.')
        if known is not None and key not in known:
            raise ConfigError(f'Extra arguments: "{key}" is not a training argument of ultralytics.')
        cleaned[key] = value
    return cleaned


def _clean_class_map(class_map):
    class_map = class_map or {}
    if not isinstance(class_map, dict):
        raise ConfigError('"class_map" must map class names to new names.')
    cleaned = {}
    for source, target in class_map.items():
        target = None if target is None else str(target).strip()
        if target == '':
            raise ConfigError(f'The new name of class "{source}" is empty.')
        cleaned[str(source)] = target
    return cleaned


def clean_config(config, for_run=False):
    """Check a config and return it in its full, normal shape. Raises ConfigError."""
    if not isinstance(config, dict):
        raise ConfigError('The config is empty.')
    base = default_config()
    data_in = config.get('data') or {}
    data = base['data']

    data['project_ids'] = _int_list(data_in.get('project_ids'), 'project_ids')
    data['batch_ids'] = _int_list(data_in.get('batch_ids'), 'batch_ids')
    reuse = data_in.get('reuse_run') if for_run else None
    if reuse not in (None, ''):
        try:
            reuse = int(reuse)
        except (TypeError, ValueError):
            raise ConfigError('"reuse_run" must be a run id.')
        if not (run_dir_of(reuse) / 'dataset' / 'data.yaml').is_file():
            raise ConfigError(f'Run {reuse} has no data snapshot to use again.')
        data['reuse_run'] = reuse
    elif not data['project_ids'] and not data['batch_ids']:
        raise ConfigError('Pick at least one project or batch to train on.')

    statuses = data_in.get('statuses') or ['verified']
    if not isinstance(statuses, list) or any(s not in IMAGE_STATUSES for s in statuses):
        raise ConfigError(f'Image statuses must be from: {", ".join(IMAGE_STATUSES)}.')
    data['statuses'] = [s for s in IMAGE_STATUSES if s in statuses]

    split_in = data_in.get('split') or {}
    mode = split_in.get('mode', 'ratio')
    if mode == 'batch':
        val_batches = _int_list(split_in.get('val_batch_ids'), 'val_batch_ids')
        if not val_batches:
            raise ConfigError('Pick at least one batch for validation.')
        data['split'] = {'mode': 'batch', 'val_batch_ids': val_batches}
    elif mode == 'ratio':
        try:
            ratio = float(split_in.get('val_ratio', 0.1))
            seed = int(split_in.get('seed', 0))
        except (TypeError, ValueError):
            raise ConfigError('The validation share and the split seed must be numbers.')
        if not 0 < ratio < 1:
            raise ConfigError('The validation share must be between 0 and 1, for example 0.1.')
        data['split'] = {'mode': 'ratio', 'val_ratio': ratio, 'seed': seed}
    else:
        raise ConfigError('The split mode must be "ratio" or "batch".')

    data['class_map'] = _clean_class_map(data_in.get('class_map'))
    rules_in = data_in.get('batch_rules') or {}
    if not isinstance(rules_in, dict):
        raise ConfigError('"batch_rules" must map batch ids to their rules.')
    rules = {}
    for key, rule in rules_in.items():
        try:
            batch_id = int(key)
        except (TypeError, ValueError):
            raise ConfigError('"batch_rules" must use batch ids.')
        if not isinstance(rule, dict):
            raise ConfigError(f'The rule of batch {batch_id} is not valid.')
        try:
            share = float(rule.get('share', 1))
        except (TypeError, ValueError):
            raise ConfigError(f'The share of batch {batch_id} must be a number.')
        if not 0 < share <= 1:
            raise ConfigError('The share of a batch must be more than 0% and at most 100%. '
                              'To leave a batch out, remove it from the job.')
        class_map = _clean_class_map(rule.get('class_map'))
        # A rule that changes nothing is not stored.
        if share < 1 or class_map:
            rules[str(batch_id)] = {'share': round(share, 4), 'class_map': class_map}
    data['batch_rules'] = rules
    data['include_empty'] = bool(data_in.get('include_empty', True))

    model_base = str((config.get('model') or {}).get('base') or '').strip()
    if not model_base:
        raise ConfigError('Pick a model to start from.')
    resolve_base_model(model_base, check_only=True)

    params_in = config.get('params') or {}
    if not isinstance(params_in, dict):
        raise ConfigError('"params" must be a set of names and values.')
    unknown = set(params_in) - PARAM_KEYS
    if unknown:
        raise ConfigError(f'Unknown parameter: {", ".join(sorted(unknown))}. Put it under extra arguments.')
    params = {spec['key']: _clean_param(spec, params_in.get(spec['key'])) for spec in PARAMS}

    return {'data': data, 'model': {'base': model_base}, 'params': params,
            'extra': clean_extra(config.get('extra'))}


def resolve_base_model(base, check_only=False):
    """The weights to start from, as a path or a name ultralytics can download."""
    if base.startswith('model:'):
        model = YOLOModel.objects.filter(pk=base[6:] if base[6:].isdigit() else 0, is_active=True).first()
        if model is None:
            raise ConfigError('The start model is not on the Models page any more.')
        if model.model_type != 'pt':
            raise ConfigError('Training can only start from a .pt model, not from ONNX.')
        if not check_only and not os.path.isfile(model.file_path):
            raise ConfigError(f'The file of model "{model.name}" is missing on the server.')
        return model.file_path
    if base.startswith('run:'):
        run_id = base[4:] if base[4:].isdigit() else 0
        path = run_dir_of(run_id) / 'train' / 'weights' / 'best.pt'
        if not TrainingRun.objects.filter(pk=run_id).exists():
            raise ConfigError('The run to start from does not exist.')
        if not check_only and not path.is_file():
            raise ConfigError(f'Run {run_id} has no best weights to start from.')
        return str(path)
    if '/' in base or '\\' in base or not base.endswith(('.pt', '.yaml')):
        raise ConfigError('The start model must be a name like yolo11m.pt.')
    return base


def train_arguments(config):
    """The arguments for ultralytics train(), without data, project, name and device."""
    params = dict(config.get('params') or {})
    cache = params.get('cache', 'no')
    params['cache'] = False if cache == 'no' else cache
    if not params.get('freeze'):
        params['freeze'] = None
    args = {**params, **(config.get('extra') or {})}
    return args


# ---------------------------------------------------------------- data

def selected_batches(data):
    """The detection batches a data config points to."""
    from django.db.models import Q
    query = Q(pk__in=data.get('batch_ids') or [])
    if data.get('project_ids'):
        query |= Q(project_id__in=data['project_ids'])
    return Batch.objects.filter(query, is_deleted=False, project__task_type='detection')


def project_ids_of(data, project_of_batch):
    """The ids of the projects a data config takes its images from, sorted.

    project_of_batch: {batch id: project id}, for the single batches of the config.
    """
    ids = set(data.get('project_ids') or [])
    for batch_id in data.get('batch_ids') or []:
        if project_of_batch.get(batch_id):
            ids.add(project_of_batch[batch_id])
    return sorted(ids)


def target_of(data, batch_id, name):
    """The model class a source class of one batch goes to. None when it is left out.

    The rule of the batch wins, then the class map of the whole job, then the name itself.
    """
    rule = (data.get('batch_rules') or {}).get(str(batch_id)) or {}
    if name in (rule.get('class_map') or {}):
        return rule['class_map'][name]
    class_map = data.get('class_map') or {}
    return class_map[name] if name in class_map else name


def share_of(data, batch_id):
    """The part of a batch's images the job uses, from 0 to 1."""
    rule = (data.get('batch_rules') or {}).get(str(batch_id)) or {}
    return float(rule.get('share', 1))


def _in_share(data, image_id, share):
    """True when an image is in the used part of its batch. The same images every time."""
    if share >= 1:
        return True
    seed = (data.get('split') or {}).get('seed', 0)
    # md5 spreads ids that follow each other evenly, so 50% is close to half of any batch.
    digest = hashlib.md5(f'share:{seed}:{image_id}'.encode()).digest()
    return int.from_bytes(digest[:8], 'big') / 2 ** 64 < share


def class_plan(batch_ids, data):
    """How the classes of the batches become the classes of the model.

    Classes are joined by their target name across batches. Returns (names, by_label):
    names is the class list of the model, by_label maps a ClassLabel row id to its index.
    A class that is left out is not in by_label.
    """
    rows = list(ClassLabel.objects.filter(batch_id__in=batch_ids)
                .order_by('class_id', 'name').values_list('id', 'name', 'batch_id'))
    names, index, by_label = [], {}, {}
    for label_id, name, batch_id in rows:
        target = target_of(data, batch_id, name)
        if target is None:
            continue
        if target not in index:
            index[target] = len(names)
            names.append(target)
        by_label[label_id] = index[target]
    return names, by_label


def preview_data(data):
    """Counts for the job form: images, and boxes per class, of a data selection."""
    from django.db.models import Count
    batches = list(selected_batches(data).order_by('project__name', 'name')
                   .values('id', 'name', 'project_id', 'project__name'))
    batch_ids = [b['id'] for b in batches]
    images = Image.objects.filter(batch_id__in=batch_ids, is_active=True, status__in=data['statuses'])
    per_batch = dict(images.order_by().values_list('batch_id').annotate(n=Count('id')))
    # With a share below 100% the counts are estimates. The snapshot of a run has the real ones.
    used = {b: round(n * share_of(data, b)) for b, n in per_batch.items()}
    total = sum(used.values())

    split = data['split']
    if split['mode'] == 'batch':
        val = sum(n for b, n in used.items() if b in set(split['val_batch_ids']))
    else:
        val = round(total * split['val_ratio'])

    box_rows = (Annotation.objects
                .filter(image__batch_id__in=batch_ids, image__is_active=True, image__status__in=data['statuses'])
                .order_by().values_list('image__batch_id', 'class_label__name').annotate(n=Count('id')))
    boxes, batch_boxes = {}, {}
    for batch_id, name, n in box_rows:
        boxes[name] = boxes.get(name, 0) + n
        batch_boxes[(batch_id, name)] = n
    # Every class of the batches is listed, also one with no boxes yet.
    source_names, batch_classes = [], {}
    for batch_id, name in (ClassLabel.objects.filter(batch_id__in=batch_ids)
                           .order_by('class_id', 'name').values_list('batch_id', 'name')):
        if name not in source_names:
            source_names.append(name)
        if name not in batch_classes.setdefault(batch_id, []):
            batch_classes[batch_id].append(name)
    class_map = data.get('class_map') or {}

    # The classes of the model, in the order the snapshot gives them.
    outputs, order = {}, []
    for name in source_names:
        for b in batches:
            if name not in batch_classes.get(b['id'], []):
                continue
            target = target_of(data, b['id'], name)
            if target is None:
                continue
            if target not in outputs:
                outputs[target] = {'name': target, 'boxes': 0, 'sources': 0}
                order.append(target)
            outputs[target]['boxes'] += round(batch_boxes.get((b['id'], name), 0) * share_of(data, b['id']))
            outputs[target]['sources'] += 1
    return {
        'batches': [{'id': b['id'], 'name': b['name'], 'project': b['project__name'],
                     'project_id': b['project_id'],
                     'images': per_batch.get(b['id'], 0),
                     'share': share_of(data, b['id']),
                     'used_images': used.get(b['id'], 0),
                     'classes': [{'name': name, 'boxes': batch_boxes.get((b['id'], name), 0),
                                  'target': target_of(data, b['id'], name)}
                                 for name in batch_classes.get(b['id'], [])]}
                    for b in batches],
        'images': total,
        'train_images': total - val,
        'val_images': val,
        'classes': [{'name': name, 'boxes': boxes.get(name, 0),
                     'target': class_map.get(name, name) if name in class_map else name}
                    for name in source_names],
        'outputs': [outputs[name] for name in order],
    }


def _in_val(split, image_id, batch_id, val_batches):
    if split['mode'] == 'batch':
        return batch_id in val_batches
    key = f"{split['seed']}:{image_id}".encode()
    return zlib.crc32(key) / 2 ** 32 < split['val_ratio']


def _clip_box(xc, yc, w, h):
    """A box cut to the image. Returns (box, was_cut), or (None, True) when nothing is left."""
    x1, y1, x2, y2 = xc - w / 2, yc - h / 2, xc + w / 2, yc + h / 2
    cx1, cy1, cx2, cy2 = max(0.0, x1), max(0.0, y1), min(1.0, x2), min(1.0, y2)
    if cx2 - cx1 <= 0 or cy2 - cy1 <= 0:
        return None, True
    cut = (cx1, cy1, cx2, cy2) != (x1, y1, x2, y2)
    return ((cx1 + cx2) / 2, (cy1 + cy2) / 2, cx2 - cx1, cy2 - cy1), cut


def build_snapshot(run, log=print):
    """Write the frozen data of a run to its dataset folder. Returns the manifest.

    No image is copied. Each image gets a link in dataset/images/<split>/ and a label
    file in dataset/labels/<split>/. ultralytics finds the label of an image by swapping
    "images" for "labels" in its path, so the links and the labels must sit side by side.
    """
    import yaml
    data = run.config['data']
    run_dir = Path(run.run_dir)

    if data.get('reuse_run'):
        source = run_dir_of(data['reuse_run']) / 'dataset'
        manifest = json.loads((source / 'manifest.json').read_text())
        manifest['reused_from'] = data['reuse_run']
        log(f"Using the data snapshot of run {data['reuse_run']} again: "
            f"{manifest['train_images']} train and {manifest['val_images']} val images.")
        return manifest

    dataset = run_dir / 'dataset'
    if dataset.exists():
        shutil.rmtree(dataset)
    for split in ('train', 'val'):
        (dataset / 'images' / split).mkdir(parents=True)
        (dataset / 'labels' / split).mkdir(parents=True)

    batch_ids = list(selected_batches(data).values_list('id', flat=True))
    if not batch_ids:
        raise ConfigError('None of the picked projects or batches exist any more.')
    names, by_label = class_plan(batch_ids, data)
    if not names:
        raise ConfigError('No class is left after the class changes.')
    log(f'Snapshot of {len(batch_ids)} batches. Classes: {", ".join(names)}')
    shares = {b: share_of(data, b) for b in batch_ids}
    for batch_id, share in shares.items():
        if share < 1:
            log(f'  Batch {batch_id}: using {share * 100:g}% of its images.')
    sampled_out = 0

    split = data['split']
    val_batches = set(split.get('val_batch_ids') or [])
    counts = {'train': 0, 'val': 0}
    boxes = {name: {'train': 0, 'val': 0} for name in names}
    missing = skipped_empty = clipped = dropped_boxes = 0

    images = (Image.objects
              .filter(batch_id__in=batch_ids, is_active=True, status__in=data['statuses'])
              .order_by('id').values_list('id', 'batch_id', 'filename', 'file_path'))

    def flush(chunk):
        nonlocal missing, skipped_empty, clipped, dropped_boxes
        ids = [row[0] for row in chunk]
        per_image = {}
        rows = (Annotation.objects.filter(image_id__in=ids)
                .values_list('image_id', 'class_label_id', 'x_center', 'y_center', 'width', 'height'))
        for image_id, label_id, xc, yc, w, h in rows.iterator(chunk_size=20000):
            index = by_label.get(label_id)
            if index is None:
                continue
            box, cut = _clip_box(xc, yc, w, h)
            if box is None:
                dropped_boxes += 1
                continue
            clipped += 1 if cut else 0
            per_image.setdefault(image_id, []).append((index, box))
        with ThreadPoolExecutor(max_workers=16) as pool:
            exists = list(pool.map(lambda row: bool(row[3]) and os.path.isfile(row[3]), chunk))
        for (image_id, batch_id, filename, file_path), found in zip(chunk, exists):
            if not found:
                missing += 1
                continue
            extension = os.path.splitext(file_path)[1].lower()
            if extension not in IMAGE_EXTENSIONS:
                missing += 1
                continue
            labels = per_image.get(image_id, [])
            if not labels and not data['include_empty']:
                skipped_empty += 1
                continue
            part = 'val' if _in_val(split, image_id, batch_id, val_batches) else 'train'
            stem = f'{image_id}_{os.path.splitext(os.path.basename(filename))[0]}'.replace(' ', '_')
            os.symlink(file_path, dataset / 'images' / part / f'{stem}{extension}')
            with open(dataset / 'labels' / part / f'{stem}.txt', 'w') as f:
                for index, (xc, yc, w, h) in labels:
                    f.write(f'{index} {xc:.6f} {yc:.6f} {w:.6f} {h:.6f}\n')
                    boxes[names[index]][part] += 1
            counts[part] += 1

    chunk, done = [], 0
    for row in images.iterator(chunk_size=5000):
        if not _in_share(data, row[0], shares.get(row[1], 1)):
            sampled_out += 1
            continue
        chunk.append(row)
        if len(chunk) == 5000:
            flush(chunk)
            done += len(chunk)
            chunk = []
            if done % 25000 == 0:
                log(f'  {done} images read')
    if chunk:
        flush(chunk)

    if counts['train'] == 0:
        raise ConfigError('The snapshot has no training images. Check the picked batches and statuses.')
    if counts['val'] == 0:
        raise ConfigError('The snapshot has no validation images. Raise the validation share or pick a validation batch.')

    with open(dataset / 'data.yaml', 'w') as f:
        yaml.safe_dump({
            'path': str(dataset), 'train': 'images/train', 'val': 'images/val',
            'names': {i: name for i, name in enumerate(names)},
        }, f, sort_keys=False)

    manifest = {
        'train_images': counts['train'], 'val_images': counts['val'],
        'classes': [{'name': name, 'train_boxes': boxes[name]['train'], 'val_boxes': boxes[name]['val']}
                    for name in names],
        'batches': len(batch_ids),
        'missing_files': missing, 'skipped_empty': skipped_empty, 'sampled_out': sampled_out,
        'clipped_boxes': clipped, 'dropped_boxes': dropped_boxes,
        'created_at': timezone.now().isoformat(), 'reused_from': None,
    }
    (dataset / 'manifest.json').write_text(json.dumps(manifest, indent=2))
    log(f"Snapshot done: {counts['train']} train and {counts['val']} val images.")
    if missing:
        log(f'  {missing} images were left out because their file is not on this server.')
    return manifest


def dataset_dir_of(run):
    reuse = (run.config.get('data') or {}).get('reuse_run')
    return (run_dir_of(reuse) if reuse else Path(run.run_dir)) / 'dataset'


# ---------------------------------------------------------------- steps and metrics

STEP_KEYS = [('snapshot', 'Snapshot data'), ('train', 'Train'), ('validate', 'Validate')]


def new_steps():
    return [{'key': key, 'label': label, 'status': 'pending', 'started_at': None, 'finished_at': None}
            for key, label in STEP_KEYS]


def set_step(run, key, status):
    """Change the status of one step and save it."""
    now = timezone.now().isoformat()
    steps = run.steps or new_steps()
    for step in steps:
        if step['key'] == key:
            step['status'] = status
            if status == 'running':
                step['started_at'], step['finished_at'] = now, None
            elif status in ('succeeded', 'failed', 'stopped'):
                step['finished_at'] = now
    if not any(step['key'] == key for step in steps):
        # A run that was queued before this step existed.
        label = dict(STEP_KEYS).get(key, key)
        steps.append({'key': key, 'label': label, 'status': status,
                      'started_at': now, 'finished_at': None if status == 'running' else now})
    run.steps = steps
    run.save(update_fields=['steps'])


def close_steps(run, status):
    """Mark the step that was running as failed or stopped."""
    steps = run.steps or []
    now = timezone.now().isoformat()
    for step in steps:
        if step['status'] == 'running':
            step['status'], step['finished_at'] = status, now
    run.steps = steps


def _number(text):
    try:
        value = float(text)
    except (TypeError, ValueError):
        return None
    return value if value == value and abs(value) != float('inf') else None


FITNESS_KEY = 'metrics/mAP50-95(B)'


def sync_metrics(run):
    """Copy new epochs from the run's results.csv into the database.

    The file is read instead of using training callbacks, because callbacks are lost
    when ultralytics trains on several GPUs (it starts its own child process).
    """
    path = Path(run.run_dir) / 'train' / 'results.csv'
    if not path.is_file():
        return 0
    known = set(run.metrics.values_list('epoch', flat=True))
    rows, new = [], []
    try:
        with open(path, newline='') as f:
            for row in csv.DictReader(f):
                values = {key.strip(): _number(value) for key, value in row.items() if key}
                epoch = values.pop('epoch', None)
                if epoch is None:
                    continue
                rows.append((int(epoch), values))
    except (OSError, csv.Error):
        return 0
    for epoch, values in rows:
        if epoch not in known:
            new.append(TrainingMetric(run=run, epoch=epoch, values=values))
    if new:
        TrainingMetric.objects.bulk_create(new, ignore_conflicts=True)
    if rows:
        best_epoch, best = max(rows, key=lambda r: r[1].get(FITNESS_KEY) or -1)
        TrainingRun.objects.filter(pk=run.pk).update(
            epoch=max(epoch for epoch, _ in rows),
            best={'epoch': best_epoch, **{k: v for k, v in best.items() if k.startswith('metrics/')}},
        )
    return len(new)


# ---------------------------------------------------------------- validation

VALIDATION_FILE = 'validation.json'
CURVE_POINTS = 101  # ultralytics gives 1000 points per curve, the page needs far fewer


def _round(value, digits=5):
    number = _number(value)
    return None if number is None else round(number, digits)


def _thin(values, points=CURVE_POINTS):
    """`points` evenly spaced values of a long list, as rounded numbers."""
    values = list(values)
    if len(values) <= points:
        return [_round(v, 4) for v in values]
    last = len(values) - 1
    return [_round(values[round(i * last / (points - 1))], 4) for i in range(points)]


def validation_report(metrics, weights='best.pt'):
    """The numbers of one ultralytics validation as plain data (for validation.json).

    `metrics` is the DetMetrics object that model.val() returns. Everything the run page
    draws comes from here: the totals, one row per class, four curves and the confusion matrix.
    """
    box = metrics.box
    names = dict(metrics.names)
    per_class_boxes = list(getattr(metrics, 'nt_per_class', None) if getattr(metrics, 'nt_per_class', None) is not None else [])
    per_class_images = list(getattr(metrics, 'nt_per_image', None) if getattr(metrics, 'nt_per_image', None) is not None else [])
    count = lambda values, class_id: int(values[class_id]) if class_id < len(values) else 0

    def f1(p, r):
        return 0.0 if not (p + r) else 2 * p * r / (p + r)

    classes = []
    for position, class_id in enumerate(list(box.ap_class_index)):
        class_id = int(class_id)
        p, r, ap50, ap = box.class_result(position)
        classes.append({
            'id': class_id, 'name': str(names.get(class_id, class_id)),
            'images': count(per_class_images, class_id), 'instances': count(per_class_boxes, class_id),
            'precision': _round(p), 'recall': _round(r), 'f1': _round(f1(float(p), float(r))),
            'map50': _round(ap50), 'map5095': _round(ap),
        })

    # Four curves, each with one line per class: [x, y (classes x points), x label, y label].
    curves = {}
    keys = ['pr', 'f1', 'precision', 'recall']
    for key, (x, y, x_label, y_label) in zip(keys, box.curves_results):
        rows = [list(row) for row in y]
        mean = [sum(column) / len(column) for column in zip(*rows)] if rows else []
        curves[key] = {
            'x_label': x_label, 'y_label': y_label, 'x': _thin(x), 'mean': _thin(mean),
            'classes': [{'name': classes[i]['name'], 'y': _thin(row)} for i, row in enumerate(rows) if i < len(classes)],
        }
    best_conf = best_f1 = None
    if curves.get('f1', {}).get('mean'):
        ys = curves['f1']['mean']
        at = max(range(len(ys)), key=lambda i: ys[i] or 0)
        best_conf, best_f1 = curves['f1']['x'][at], ys[at]

    confusion = None
    matrix = getattr(getattr(metrics, 'confusion_matrix', None), 'matrix', None)
    if matrix is not None:
        size = len(matrix)
        labels = [str(names.get(i, i)) for i in range(size - 1)] + ['background']
        # matrix[predicted][true], as ultralytics keeps it. The last row and column are "background":
        # a box the model drew where nothing is labelled, or a labelled box the model missed.
        confusion = {'names': labels, 'matrix': [[int(v) for v in row] for row in matrix]}

    p, r, map50, map5095 = box.mean_results()
    speed = {k: _round(v, 2) for k, v in (metrics.speed or {}).items() if k in ('preprocess', 'inference', 'postprocess')}
    return {
        'version': 1,
        'source': 'validation',
        'weights': weights,
        'created_at': timezone.now().isoformat(),
        'images': None,  # ultralytics does not keep the image count on the metrics. validate_run fills it.
        'instances': int(sum(per_class_boxes)) if per_class_boxes else None,
        'overall': {
            'precision': _round(p), 'recall': _round(r), 'f1': _round(f1(float(p), float(r))),
            'map50': _round(map50), 'map75': _round(getattr(box, 'map75', None)), 'map5095': _round(map5095),
        },
        'best_f1': {'confidence': best_conf, 'f1': best_f1},
        'speed_ms': speed,
        'classes': classes,
        'curves': curves,
        'confusion': confusion,
    }


ANSI_CODE = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]')
LOG_TABLE_HEAD = re.compile(r'^\s*Class\s+Images\s+Instances\s+Box\(P\s+R\s+mAP50\s+mAP50-95\)')
LOG_TABLE_ROW = re.compile(
    r'^\s*(?P<name>.+?)\s+(?P<images>\d+)\s+(?P<instances>\d+)\s+'
    r'(?P<p>[\d.eE+-]+)\s+(?P<r>[\d.eE+-]+)\s+(?P<m50>[\d.eE+-]+)\s+(?P<m>[\d.eE+-]+)\s*$')


def validation_from_log(run):
    """The per-class table of the last validation, read from the run's log.

    For runs that finished before the Validate step existed. Ultralytics prints this
    table when it checks best.pt at the end of training. There are no curves in the log.
    """
    path = Path(run.run_dir) / 'train.log' if run.run_dir else None
    if not path or not path.is_file():
        return None
    try:
        with open(path, 'rb') as f:
            f.seek(max(0, path.stat().st_size - 400_000))
            text = f.read().decode('utf-8', errors='replace')
    except OSError:
        return None
    # The progress bar writes terminal codes (like "clear this line") in front of its lines.
    text = ANSI_CODE.sub('', text)
    lines = text.replace('\r', '\n').split('\n')
    starts = [i for i, line in enumerate(lines) if LOG_TABLE_HEAD.match(line)]
    if not starts:
        return None
    rows = []
    for line in lines[starts[-1] + 1:]:
        match = LOG_TABLE_ROW.match(line)
        if not match:
            if rows:
                break
            continue  # the progress bar line between the head and the table
        rows.append(match)
    if not rows or rows[0]['name'].strip() != 'all':
        return None

    def f1(p, r):
        return 0.0 if not (p + r) else round(2 * p * r / (p + r), 5)

    def numbers(match):
        p, r = float(match['p']), float(match['r'])
        return {'images': int(match['images']), 'instances': int(match['instances']),
                'precision': p, 'recall': r, 'f1': f1(p, r),
                'map50': float(match['m50']), 'map5095': float(match['m'])}

    total = numbers(rows[0])
    classes = [{'id': i, 'name': match['name'].strip(), **numbers(match)} for i, match in enumerate(rows[1:])]
    names = [c.get('name') for c in (run.snapshot or {}).get('classes') or []]
    if not classes and len(names) == 1:
        # With one class ultralytics prints only the "all" line, and it is that class.
        classes = [{'id': 0, 'name': names[0], **total}]
    return {
        'version': 1,
        'source': 'log',
        'weights': 'best.pt',
        'created_at': None,
        'images': total.pop('images'),
        'instances': total.pop('instances'),
        'overall': {**total, 'map75': None},
        'best_f1': None,
        'speed_ms': {},
        'classes': classes,
        'curves': {},
        'confusion': None,
    }


def validation_of(run):
    """The validation numbers of a finished run, or None. See validation_report."""
    if not run.run_dir:
        return None
    path = Path(run.run_dir) / VALIDATION_FILE
    if path.is_file():
        try:
            return json.loads(path.read_text())
        except (OSError, ValueError):
            pass
    if run.status in TrainingRun.ACTIVE_STATUSES:
        return None
    return validation_from_log(run)


VALIDATE_WAITING = ('queued', 'running')


def validate_step(run):
    return next((s for s in run.steps or [] if s.get('key') == 'validate'), None)


def validation_blocker(run):
    """Why this run can not be validated now. An empty text when it can."""
    if run.status in TrainingRun.ACTIVE_STATUSES:
        return 'This run is still going. It is validated when training ends.'
    if not run.run_dir:
        return 'This run has no files.'
    weights = Path(run.run_dir) / 'train' / 'weights'
    if not ((weights / 'best.pt').is_file() or (weights / 'last.pt').is_file()):
        return 'This run has no saved weights to validate.'
    if not (dataset_dir_of(run) / 'data.yaml').is_file():
        return 'The data snapshot of this run is gone, so it can not be validated.'
    step = validate_step(run)
    if step and step.get('status') in VALIDATE_WAITING:
        return 'This run is being validated already.'
    return ''


def request_validation(run):
    """Ask the trainer to validate a finished run. It starts when a GPU is free.

    The request is the Validate step with the status "queued". The trainer looks for it.
    """
    steps = [s for s in run.steps or [] if s.get('key') != 'validate']
    steps.append({'key': 'validate', 'label': dict(STEP_KEYS)['validate'], 'status': 'queued',
                  'started_at': None, 'finished_at': None})
    run.steps = steps
    run.save(update_fields=['steps'])


def validate_run(run, device='cpu', log=print):
    """Check the best weights of a run on its validation images and save validation.json.

    Also writes the usual ultralytics plots (curves, confusion matrix, example images) to
    the folder "val" of the run.
    """
    run_dir = Path(run.run_dir)
    weights = run_dir / 'train' / 'weights' / 'best.pt'
    if not weights.is_file():
        weights = run_dir / 'train' / 'weights' / 'last.pt'
    if not weights.is_file():
        raise ConfigError('This run has no saved weights to validate.')
    data = dataset_dir_of(run) / 'data.yaml'
    if not data.is_file():
        raise ConfigError('The data snapshot of this run is gone, so it can not be validated.')
    params = (run.config or {}).get('params') or {}
    from ultralytics import YOLO

    log(f'Validating {weights.name} on the validation images...')
    arguments = {'data': str(data), 'split': 'val', 'plots': True,
                 'project': str(run_dir), 'name': 'val', 'exist_ok': True, 'verbose': True}
    if device is not None:  # None: ultralytics chooses
        arguments['device'] = device
    if params.get('imgsz'):
        arguments['imgsz'] = params['imgsz']
    metrics = YOLO(str(weights)).val(**arguments)
    report = validation_report(metrics, weights=weights.name)
    report['images'] = (run.snapshot or {}).get('val_images')
    target = run_dir / VALIDATION_FILE
    temporary = target.with_suffix('.json.tmp')
    temporary.write_text(json.dumps(report))
    os.replace(temporary, target)
    log(f'Validation saved: mAP50-95 {report["overall"]["map5095"]}, mAP50 {report["overall"]["map50"]}.')
    return report


# ---------------------------------------------------------------- GPUs

def read_gpus():
    """The GPUs of this machine, from nvidia-smi. An empty list when there are none."""
    try:
        out = subprocess.run(
            ['nvidia-smi', '--query-gpu=index,name,memory.used,memory.total,utilization.gpu',
             '--format=csv,noheader,nounits'],
            capture_output=True, text=True, timeout=10, check=True).stdout
    except (OSError, subprocess.SubprocessError):
        return []
    gpus = []
    for line in out.strip().splitlines():
        parts = [p.strip() for p in line.split(',')]
        if len(parts) != 5:
            continue
        try:
            gpus.append({'index': int(parts[0]), 'name': parts[1], 'memory_used': int(parts[2]),
                         'memory_total': int(parts[3]), 'utilization': int(parts[4])})
        except ValueError:
            continue
    return gpus


def read_heartbeat():
    """What the trainer wrote last: its GPUs and the time. None when it never ran."""
    try:
        return json.loads(heartbeat_path().read_text())
    except (OSError, ValueError):
        return None
