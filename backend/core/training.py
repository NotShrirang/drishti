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
    {'key': 'yolo_detect', 'label': 'YOLO object detection', 'task': 'detect',
     'description': 'Trains a YOLO model on the boxes of detection projects.'},
    {'key': 'yolo_classify', 'label': 'YOLO classification', 'task': 'classify',
     'description': 'Trains a YOLO classifier on the images of classification projects. '
                    'Each image has one class.'},
]
TASKS = {t['key']: t['task'] for t in TEMPLATES}
# The task type of the projects each task reads.
PROJECT_TYPES = {'detect': 'detection', 'classify': 'classification'}


def task_of(template):
    """'detect' or 'classify', from the template of a job."""
    return TASKS.get(template, 'detect')


def task_of_config(config):
    """The task of a job or run config. Configs from before classification have none: detect."""
    task = ((config or {}).get('data') or {}).get('task')
    return task if task in PROJECT_TYPES else 'detect'


BASE_MODELS = [
    'yolo11n.pt', 'yolo11s.pt', 'yolo11m.pt', 'yolo11l.pt', 'yolo11x.pt',
    'yolo26n.pt', 'yolo26s.pt', 'yolo26m.pt', 'yolo26l.pt', 'yolo26x.pt',
    'yolov8n.pt', 'yolov8s.pt', 'yolov8m.pt', 'yolov8l.pt', 'yolov8x.pt',
]
BASE_MODELS_CLASSIFY = [
    'yolo11n-cls.pt', 'yolo11s-cls.pt', 'yolo11m-cls.pt', 'yolo11l-cls.pt', 'yolo11x-cls.pt',
    'yolov8n-cls.pt', 'yolov8s-cls.pt', 'yolov8m-cls.pt', 'yolov8l-cls.pt', 'yolov8x-cls.pt',
]
# A classifier looks at small images, so its usual size is much smaller.
CLASSIFY_DEFAULTS = {'imgsz': 224, 'batch': 64}


def base_models_of(task):
    """The standard start models of a task, as {"value", "label", "group"} rows for the form."""
    if task != 'classify':
        return [{'value': name, 'label': name, 'group': 'YOLO'} for name in BASE_MODELS]
    rows = [{'value': name, 'label': name, 'group': 'YOLO'} for name in BASE_MODELS_CLASSIFY]
    rows += [{'value': TORCHVISION_PREFIX + m['name'], 'label': m['name'], 'group': m['family']}
             for m in torchvision_models()]
    return rows


# Classifiers from torchvision, with their ImageNet weights. "tv:resnet50" in a config.
# The run cuts off the network's own classifier and puts the YOLO classification head on
# top (see torchvision_model_file), so training, numbers and validation stay the same as
# for a YOLO classifier. Only families whose last layers can be cut cleanly are listed:
# ViT, MaxViT, GoogLeNet and Inception can not.
TORCHVISION_PREFIX = 'tv:'
TORCHVISION_FAMILIES = [
    ('resnet', 'ResNet'), ('resnext', 'ResNeXt'), ('wide_resnet', 'Wide ResNet'),
    ('efficientnet_b', 'EfficientNet'), ('efficientnet_v2', 'EfficientNet V2'),
    ('mobilenet', 'MobileNet'), ('mnasnet', 'MnasNet'), ('shufflenet', 'ShuffleNet'),
    ('squeezenet', 'SqueezeNet'), ('regnet', 'RegNet'), ('convnext', 'ConvNeXt'),
    ('densenet', 'DenseNet'), ('vgg', 'VGG'), ('swin', 'Swin Transformer'),
]


def _natural(name):
    """resnet18 before resnet101: numbers in a name are compared as numbers."""
    return [int(part) if part.isdigit() else part for part in re.split(r'(\d+)', name)]


_TORCHVISION_MODELS = None


def torchvision_models():
    """Every torchvision classifier that can be trained, as [{"name", "family"}]. Read once."""
    global _TORCHVISION_MODELS
    if _TORCHVISION_MODELS is None:
        try:
            import torchvision
            names = torchvision.models.list_models(module=torchvision.models)
        except Exception:
            names = []
        rows = []
        for prefix, family in TORCHVISION_FAMILIES:
            for name in sorted((n for n in names if n.startswith(prefix)), key=_natural):
                rows.append({'name': name, 'family': family})
        _TORCHVISION_MODELS = rows
    return _TORCHVISION_MODELS


def torchvision_cut(name, size=224):
    """How to use a torchvision classifier as a backbone: (channels, layers to cut off).

    The network is built once without weights. Its last layers (pooling, classifier) are
    cut off one by one until what is left gives a feature map (N, C, H, W) with H and W
    above 1. That is where the YOLO classification head goes.
    """
    import torch
    from ultralytics.nn.modules.block import TorchVision

    try:
        layers = list(TorchVision(name, weights=None, unwrap=True, truncate=0).m.children())
    except Exception as e:
        raise ConfigError(f'The torchvision model "{name}" could not be built: {e}')
    with torch.no_grad():
        for cut in range(1, min(5, len(layers))):
            try:
                out = torch.nn.Sequential(*layers[:-cut]).eval()(torch.zeros(1, 3, size, size))
            except Exception:
                continue
            if out.dim() == 4 and out.shape[2] > 1 and out.shape[3] > 1:
                return int(out.shape[1]), cut
    raise ConfigError(f'The torchvision model "{name}" can not be used as a classifier here.')


def torchvision_model_file(run, base, log=print):
    """Write the model file of a run that starts from a torchvision classifier. Returns its path.

    The file is a small ultralytics model config: the torchvision network with its ImageNet
    weights as the backbone, and the YOLO classification head. The number of classes is
    set again from the data when the training starts.
    """
    import yaml
    name = base[len(TORCHVISION_PREFIX):]
    channels, cut = torchvision_cut(name)
    classes = len((run.snapshot or {}).get('classes') or []) or 1000
    path = Path(run.run_dir) / f'model-{name}.yaml'
    with open(path, 'w') as f:
        yaml.safe_dump({
            'nc': classes,
            'backbone': [[-1, 1, 'TorchVision', [channels, name, 'DEFAULT', True, cut]]],
            'head': [[-1, 1, 'Classify', ['nc']]],
        }, f, sort_keys=False)
    log(f'Torchvision model {name}: ImageNet weights, the last {cut} layers replaced by the '
        f'YOLO classification head ({channels} channels in).')
    return str(path)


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
# The highest "fill small classes up to" a classifier job may ask for.
MAX_FILL = 20000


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

def default_config(task='detect'):
    params = {p['key']: p['default'] for p in PARAMS}
    if task == 'classify':
        params.update(CLASSIFY_DEFAULTS)
    return {
        'data': {
            'task': task,
            'project_ids': [], 'batch_ids': [], 'statuses': ['verified'],
            'split': {'mode': 'ratio', 'val_ratio': 0.1, 'seed': 0},
            'class_map': {}, 'batch_rules': {}, 'include_empty': task != 'classify', 'reuse_run': None,
            # Classifiers only: a class with fewer training images than this gets augmented
            # copies until it has this many. 0 is off. See _fill_small_classes.
            'min_train_images': 0,
            # Classifiers only: a class with more training images keeps a random set of
            # this many. 0 is off. See _cap_large_classes.
            'max_train_images': 0,
            # Classifiers only: a class with more validation images keeps a random set of
            # this many, so one big class does not decide the accuracy. 0 is off.
            'max_val_images': 0,
        },
        'model': {'base': 'yolo11n-cls.pt' if task == 'classify' else 'yolo11m.pt'},
        'params': params,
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


def clean_config(config, for_run=False, task=None):
    """Check a config and return it in its full, normal shape. Raises ConfigError.

    task: 'detect' or 'classify'. Without it, the task that is in the config is kept.
    """
    if not isinstance(config, dict):
        raise ConfigError('The config is empty.')
    task = task if task in PROJECT_TYPES else task_of_config(config)
    base = default_config(task)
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
        if task_of_config(TrainingRun.objects.filter(pk=reuse).values_list('config', flat=True).first()) != task:
            raise ConfigError(f'The data snapshot of run {reuse} is for another kind of model.')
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
    # An image without a class can not teach a classifier anything, so it is always left out.
    data['include_empty'] = task != 'classify' and bool(data_in.get('include_empty', True))
    try:
        fill = int(data_in.get('min_train_images') or 0)
    except (TypeError, ValueError):
        raise ConfigError('"Fill small classes up to" must be a whole number.')
    if not 0 <= fill <= MAX_FILL:
        raise ConfigError(f'"Fill small classes up to" must be between 0 and {MAX_FILL}.')
    data['min_train_images'] = fill if task == 'classify' else 0
    try:
        cap = int(data_in.get('max_train_images') or 0)
    except (TypeError, ValueError):
        raise ConfigError('"Cap large classes at" must be a whole number.')
    if cap < 0:
        raise ConfigError('"Cap large classes at" can not be below 0.')
    if cap and fill and cap < fill:
        raise ConfigError('"Cap large classes at" must be at least "Fill small classes up to".')
    data['max_train_images'] = cap if task == 'classify' else 0
    try:
        val_cap = int(data_in.get('max_val_images') or 0)
    except (TypeError, ValueError):
        raise ConfigError('"Cap validation per class at" must be a whole number.')
    if val_cap < 0:
        raise ConfigError('"Cap validation per class at" can not be below 0.')
    data['max_val_images'] = val_cap if task == 'classify' else 0

    model_base = str((config.get('model') or {}).get('base') or '').strip()
    if not model_base:
        raise ConfigError('Pick a model to start from.')
    resolve_base_model(model_base, check_only=True)
    if model_base.startswith(TORCHVISION_PREFIX) and task != 'classify':
        raise ConfigError('A torchvision classifier can only start a classification job.')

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
    if base.startswith(TORCHVISION_PREFIX):
        # The run turns it into a model file, see torchvision_model_file.
        if base[len(TORCHVISION_PREFIX):] not in {m['name'] for m in torchvision_models()}:
            raise ConfigError(f'"{base[len(TORCHVISION_PREFIX):]}" is not a torchvision model that can be trained here.')
        return base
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
    """The batches a data config points to: detection batches, or classification batches."""
    from django.db.models import Q
    query = Q(pk__in=data.get('batch_ids') or [])
    if data.get('project_ids'):
        query |= Q(project_id__in=data['project_ids'])
    project_type = PROJECT_TYPES[task_of_config({'data': data})]
    return Batch.objects.filter(query, is_deleted=False, project__task_type=project_type)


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

    if data.get('task') == 'classify':
        # One class per image: the "boxes" of a class are its images.
        box_rows = (images.exclude(class_label__isnull=True).order_by()
                    .values_list('batch_id', 'class_label__name').annotate(n=Count('id')))
    else:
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

    if data.get('task') == 'classify':
        return build_classify_snapshot(run, log=log)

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


def _augment_one(image, rng):
    """One augmented copy of a crop: flips, a small turn, a zoom-in and colour changes.

    The changes are mild, so the copy still shows the same kind of defect.
    """
    from PIL import ImageEnhance, ImageFilter, ImageOps, ImageStat
    out = image
    if rng.random() < 0.5:
        out = ImageOps.mirror(out)
    if rng.random() < 0.3:
        out = ImageOps.flip(out)
    if rng.random() < 0.5:
        # Turn by a small angle. The corners are filled with the mean colour, not black.
        mean = tuple(int(v) for v in ImageStat.Stat(out).mean)
        out = out.rotate(rng.uniform(-15, 15), resample=2, expand=False, fillcolor=mean)
    if rng.random() < 0.7:
        # Keep 80% to 100% of each side, at a random place.
        w, h = out.size
        keep = rng.uniform(0.8, 1.0)
        cw, ch = max(1, int(w * keep)), max(1, int(h * keep))
        x, y = rng.randint(0, w - cw), rng.randint(0, h - ch)
        out = out.crop((x, y, x + cw, y + ch)).resize((w, h), resample=2)
    for enhance, low, high in ((ImageEnhance.Brightness, 0.75, 1.25), (ImageEnhance.Contrast, 0.75, 1.25),
                               (ImageEnhance.Color, 0.7, 1.3)):
        if rng.random() < 0.7:
            out = enhance(out).enhance(rng.uniform(low, high))
    if rng.random() < 0.2:
        out = out.filter(ImageFilter.GaussianBlur(radius=rng.uniform(0.3, 1.0)))
    return out


def _cap_large_classes(dataset, used, folders, files_of, cap, seed, log=print, part='train'):
    """Keep at most [cap] images per class in [part]: a random set, the same for the same seed.

    The links of the other images are removed from dataset/<part>/<class>/, so they are not
    used. Returns {class: images left out}.
    """
    if cap <= 0:
        return {}
    import random
    word = 'training' if part == 'train' else 'validation'
    removed = {}
    for name in used:
        files = files_of.get(name) or []
        if len(files) <= cap:
            continue
        # The train cap keeps its old seed text, so old runs pick the same images again.
        rng = random.Random(f'{seed}:cap:{name}' if part == 'train' else f'{seed}:cap-{part}:{name}')
        keep = set(rng.sample(range(len(files)), cap))
        folder = dataset / part / folders[name]
        for i, (path, stem) in enumerate(files):
            if i not in keep:
                (folder / f'{stem}{os.path.splitext(path)[1].lower()}').unlink(missing_ok=True)
        files_of[name] = [f for i, f in enumerate(files) if i in keep]
        removed[name] = len(files) - cap
        log(f'  {name}: {len(files)} {word} images, {cap} kept at random.')
    if removed:
        log(f'Capped {len(removed)} large classes at {cap} {word} images, '
            f'{sum(removed.values())} images left out of {word}.')
    return removed


def _fill_small_classes(dataset, used, folders, train_files, target, seed, log=print):
    """Add augmented copies to each class with fewer than [target] training images.

    The copies are real files in dataset/train/<class>/, named aug_<n>_<source>.jpg. The
    validation images are never touched, so the accuracy is still measured on real images.
    Each source image gets about the same number of copies. Returns {class: copies added}.
    """
    if target <= 0:
        return {}
    import random
    from PIL import Image as PILImage
    added = {}
    for name in used:
        sources = train_files.get(name) or []
        need = target - len(sources)
        if need <= 0 or not sources:
            continue
        rng = random.Random(f'{seed}:{name}')
        folder = dataset / 'train' / folders[name]
        made = failed = 0
        for k in range(need):
            path, stem = sources[k % len(sources)]
            try:
                with PILImage.open(path) as img:
                    copy = _augment_one(img.convert('RGB'), rng)
                copy.save(folder / f'aug_{k}_{stem}.jpg', quality=95)
                made += 1
            except Exception:
                failed += 1
        added[name] = made
        log(f'  {name}: {len(sources)} training images, {made} augmented copies added'
            + (f' ({failed} failed)' if failed else '') + '.')
    if added:
        log(f'Filled {len(added)} small classes up to {target} training images with {sum(added.values())} augmented copies.')
    return added


def build_classify_snapshot(run, log=print):
    """The data snapshot of a classification run: one folder per class, with links to the images.

    dataset/train/<class>/ and dataset/val/<class>/, as ultralytics wants it. The classes of
    the model are the folder names in alphabetical order. data.yaml is not read by the
    training. It is written so the rest of the code finds a snapshot the same way as for boxes.
    """
    import yaml
    from .classification import safe_folder_name

    data = run.config['data']
    dataset = Path(run.run_dir) / 'dataset'
    if dataset.exists():
        shutil.rmtree(dataset)
    dataset.mkdir(parents=True)

    batch_ids = list(selected_batches(data).values_list('id', flat=True))
    if not batch_ids:
        raise ConfigError('None of the picked projects or batches exist any more.')
    names, by_label = class_plan(batch_ids, data)
    if not names:
        raise ConfigError('No class is left after the class changes.')
    # Two classes must not end in the same folder.
    folders = {}
    for name in names:
        folder = safe_folder_name(name)
        if folder in folders.values():
            raise ConfigError(f'The class "{name}" has the same folder name as another class. Rename one of them.')
        folders[name] = folder
    shares = {b: share_of(data, b) for b in batch_ids}
    split = data['split']
    val_batches = set(split.get('val_batch_ids') or [])
    counts = {name: {'train': 0, 'val': 0} for name in names}
    missing = no_class = sampled_out = 0
    train_files = {}  # class name: [(file path, file stem)] of its training images
    val_files = {}  # the same for its validation images

    images = (Image.objects
              .filter(batch_id__in=batch_ids, is_active=True, status__in=data['statuses'])
              .order_by('id').values_list('id', 'batch_id', 'filename', 'file_path', 'class_label_id'))
    made = set()
    for image_id, batch_id, filename, file_path, label_id in images.iterator(chunk_size=5000):
        index = by_label.get(label_id)
        if index is None:
            no_class += 1
            continue
        if not _in_share(data, image_id, shares.get(batch_id, 1)):
            sampled_out += 1
            continue
        extension = os.path.splitext(file_path or '')[1].lower()
        if extension not in IMAGE_EXTENSIONS or not os.path.isfile(file_path):
            missing += 1
            continue
        name = names[index]
        part = 'val' if _in_val(split, image_id, batch_id, val_batches) else 'train'
        folder = dataset / part / folders[name]
        if folder not in made:
            folder.mkdir(parents=True, exist_ok=True)
            made.add(folder)
        stem = f'{image_id}_{os.path.splitext(os.path.basename(filename))[0]}'.replace(' ', '_')
        os.symlink(file_path, folder / f'{stem}{extension}')
        counts[name][part] += 1
        (train_files if part == 'train' else val_files).setdefault(name, []).append((file_path, stem))

    # A class with no training image can not be learned, and an empty folder stops the training.
    used = [name for name in names if counts[name]['train'] > 0]
    removed = _cap_large_classes(dataset, used, folders, train_files, data.get('max_train_images') or 0,
                                 split.get('seed', 0), log)
    for name, n in removed.items():
        counts[name]['train'] -= n
    added = _fill_small_classes(dataset, used, folders, train_files, data.get('min_train_images') or 0,
                                split.get('seed', 0), log)
    for name, n in added.items():
        counts[name]['train'] += n
    val_removed = _cap_large_classes(dataset, used, folders, val_files, data.get('max_val_images') or 0,
                                     split.get('seed', 0), log, part='val')
    for name, n in val_removed.items():
        counts[name]['val'] -= n
    for name in names:
        if name not in used and (dataset / 'val' / folders[name]).exists():
            shutil.rmtree(dataset / 'val' / folders[name])
    train = sum(counts[name]['train'] for name in used)
    val = sum(counts[name]['val'] for name in used)
    if train == 0:
        raise ConfigError('The snapshot has no training images. Check the picked batches and statuses, '
                          'and that the images have a class.')
    if val == 0:
        raise ConfigError('The snapshot has no validation images. Raise the validation share or pick a validation batch.')
    if len(used) < 2:
        raise ConfigError('A classifier needs at least two classes with training images.')
    no_val = [name for name in used if counts[name]['val'] == 0]
    if no_val:
        # The training still runs, but its accuracy says nothing about these classes, and
        # with fewer than two classes in validation the accuracy is not useful at all.
        log(f'Warning: no validation image for {", ".join(no_val)}. Raise the validation share '
            f'or pick a validation batch that has them.')
    # ultralytics numbers the classes by folder name, in alphabetical order.
    ordered = sorted(used, key=lambda name: folders[name])
    with open(dataset / 'data.yaml', 'w') as f:
        yaml.safe_dump({'path': str(dataset), 'train': 'train', 'val': 'val',
                        'names': {i: folders[name] for i, name in enumerate(ordered)}}, f, sort_keys=False)
    manifest = {
        'task': 'classify',
        'train_images': train, 'val_images': val,
        # The counts keep the names of the box snapshot. Here one "box" is one image.
        'classes': [{'name': name, 'train_boxes': counts[name]['train'], 'val_boxes': counts[name]['val'],
                     'augmented': added.get(name, 0), 'capped': removed.get(name, 0),
                     'val_capped': val_removed.get(name, 0)}
                    for name in ordered],
        'augmented_images': sum(added.values()),
        'capped_images': sum(removed.values()),
        'val_capped_images': sum(val_removed.values()),
        'batches': len(batch_ids),
        'missing_files': missing, 'skipped_empty': no_class, 'sampled_out': sampled_out,
        'clipped_boxes': 0, 'dropped_boxes': 0,
        'created_at': timezone.now().isoformat(), 'reused_from': None,
    }
    (dataset / 'manifest.json').write_text(json.dumps(manifest, indent=2))
    log(f'Snapshot done: {train} train and {val} val images in {len(ordered)} classes: {", ".join(ordered)}')
    if no_class:
        log(f'  {no_class} images were left out because they have no class (or their class is left out).')
    if missing:
        log(f'  {missing} images were left out because their file is not on this server.')
    return manifest


def dataset_dir_of(run):
    reuse = (run.config.get('data') or {}).get('reuse_run')
    return (run_dir_of(reuse) if reuse else Path(run.run_dir)) / 'dataset'


def train_data_of(run):
    """What ultralytics gets as "data": the data.yaml for boxes, the dataset folder for a classifier."""
    dataset = dataset_dir_of(run)
    return str(dataset) if task_of_config(run.config) == 'classify' else str(dataset / 'data.yaml')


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
FITNESS_KEY_CLASSIFY = 'metrics/accuracy_top1'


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
        key = FITNESS_KEY_CLASSIFY if task_of_config(run.config) == 'classify' else FITNESS_KEY
        best_epoch, best = max(rows, key=lambda r: r[1].get(key) or -1)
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


def classify_report(metrics, weights='best.pt', class_names=None):
    """The numbers of the validation of a classifier (for validation.json).

    `metrics` is the ClassifyMetrics object that model.val() returns. It does not know the
    class names, so they come from the snapshot, in the order of the model. The numbers per
    class are worked out from the confusion matrix. Its extra "background" row and column
    are always empty for a classifier and are cut off.
    """
    names = dict(enumerate(class_names or [])) or dict(getattr(metrics, 'names', None) or {})
    matrix = getattr(getattr(metrics, 'confusion_matrix', None), 'matrix', None)
    classes, confusion, total, right = [], None, 0, 0
    if matrix is not None:
        # matrix[predicted][true], as ultralytics keeps it.
        grid = [[int(v) for v in row] for row in matrix]
        size = len(grid)
        if not names:
            names = {i: str(i) for i in range(size)}
        size = min(size, len(names))
        grid = [row[:size] for row in grid[:size]]
        for i in range(size):
            hit = grid[i][i]
            said = sum(grid[i])
            real = sum(grid[row][i] for row in range(size))
            p = hit / said if said else 0.0
            r = hit / real if real else 0.0
            classes.append({'id': i, 'name': str(names.get(i, i)), 'images': real, 'instances': real,
                            'precision': _round(p), 'recall': _round(r),
                            'f1': _round(2 * p * r / (p + r) if p + r else 0.0)})
            total += real
            right += hit
        confusion = {'names': [str(names.get(i, i)) for i in range(size)], 'matrix': grid}
    seen = [c for c in classes if c['images']]
    mean = lambda key: _round(sum(c[key] for c in seen) / len(seen)) if seen else None
    speed = {k: _round(v, 2) for k, v in (getattr(metrics, 'speed', None) or {}).items()
             if k in ('preprocess', 'inference', 'postprocess')}
    return {
        'version': 1,
        'task': 'classify',
        'source': 'validation',
        'weights': weights,
        'created_at': timezone.now().isoformat(),
        'images': total or None,
        'instances': total or None,
        'overall': {
            'top1': _round(getattr(metrics, 'top1', None)), 'top5': _round(getattr(metrics, 'top5', None)),
            # The mean over the classes, so a small class counts as much as a big one.
            'precision': mean('precision'), 'recall': mean('recall'), 'f1': mean('f1'),
            'right': right, 'wrong': total - right,
        },
        'speed_ms': speed,
        'classes': classes,
        'curves': {},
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
    # The table in the log is only read for box models.
    if run.status in TrainingRun.ACTIVE_STATUSES or task_of_config(run.config) == 'classify':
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
    if not (dataset_dir_of(run) / 'data.yaml').is_file():
        raise ConfigError('The data snapshot of this run is gone, so it can not be validated.')
    classify = task_of_config(run.config) == 'classify'
    params = (run.config or {}).get('params') or {}
    from ultralytics import YOLO

    log(f'Validating {weights.name} on the validation images...')
    arguments = {'data': train_data_of(run), 'split': 'val', 'plots': True,
                 'project': str(run_dir), 'name': 'val', 'exist_ok': True, 'verbose': True}
    if device is not None:  # None: ultralytics chooses
        arguments['device'] = device
    if params.get('imgsz'):
        arguments['imgsz'] = params['imgsz']
    metrics = YOLO(str(weights)).val(**arguments)
    if classify:
        class_names = [c.get('name') for c in (run.snapshot or {}).get('classes') or []]
        report = classify_report(metrics, weights=weights.name, class_names=class_names)
    else:
        report = validation_report(metrics, weights=weights.name)
    report['images'] = (run.snapshot or {}).get('val_images') or report.get('images')
    target = run_dir / VALIDATION_FILE
    temporary = target.with_suffix('.json.tmp')
    temporary.write_text(json.dumps(report))
    os.replace(temporary, target)
    if classify:
        log(f'Validation saved: top-1 accuracy {report["overall"]["top1"]}, top-5 {report["overall"]["top5"]}.')
    else:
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
