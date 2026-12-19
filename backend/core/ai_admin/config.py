"""Every setting of the AI admin. Each one can be changed with an environment variable."""
import os


def _float(name, default):
    try:
        return float(os.environ.get(name, default))
    except ValueError:
        return float(default)


def _int(name, default):
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return int(default)


# ---------------------------------------------------------------- frame graph

# Fingerprints have 64 bits. Two frames whose fingerprints differ in more bits than this
# are too different to follow a box from one to the other: no track links them.
# Tracks match boxes by overlap, and that only works when little moved between the frames.
# Measured on road videos filmed from a driving car and cut every 20th frame: frames that
# follow each other differ in 12 to 25 bits (median), and tracks between them were noise.
SCENE_CUT_BITS = _int('AI_ADMIN_SCENE_CUT_BITS', 10)
# Two frames whose fingerprints differ in at most this many bits look the same.
SIMILAR_BITS = _int('AI_ADMIN_SIMILAR_BITS', 5)
# For "looks the same", every box must also overlap its partner this much (IoU, 0 to 1).
SIMILAR_IOU = _float('AI_ADMIN_SIMILAR_IOU', 0.85)
# After this many copied frames in a row, the next frame is checked by the judge again.
SIMILAR_CHAIN = _int('AI_ADMIN_SIMILAR_CHAIN', 8)
# This share of the similar frames goes to the judge anyway, to measure how safe copying is.
AUDIT_SHARE = _float('AI_ADMIN_AUDIT_SHARE', 0.02)

# Two boxes in neighbouring frames are the same object when they overlap at least this much.
TRACK_IOU = _float('AI_ADMIN_TRACK_IOU', 0.2)
# With less overlap they can still be the same object, when the centre moved less than
# this many box sizes and the box kept about the same size.
TRACK_MOVE = _float('AI_ADMIN_TRACK_MOVE', 1.5)
TRACK_SIZE_RATIO = _float('AI_ADMIN_TRACK_SIZE_RATIO', 2.5)

# ---------------------------------------------------------------- rule checks

# Two boxes of the same class that overlap this much are one object drawn twice.
DUPLICATE_IOU = _float('AI_ADMIN_DUPLICATE_IOU', 0.9)
# A box smaller than this many pixels on a side is a mistake (a stray click).
MIN_BOX_PIXELS = _float('AI_ADMIN_MIN_BOX_PIXELS', 3)

# ---------------------------------------------------------------- decision

# What to do when the track checks have a doubt but the judge says the frame is fine.
# 'recheck': the checks do not agree, so the image goes back to the annotator.
# 'trust_judge': the judge wins and the image is verified.
TRACK_DOUBT_POLICY = os.environ.get('AI_ADMIN_TRACK_DOUBT_POLICY', 'recheck')
# After this many flags by the AI admin on one image, it stops and leaves it for a human.
MAX_ROUNDS = _int('AI_ADMIN_MAX_ROUNDS', 2)

# ---------------------------------------------------------------- judge model

JUDGE_URL = os.environ.get('AI_ADMIN_JUDGE_URL', 'http://drishti-qwen:8000/v1')
JUDGE_MODEL = os.environ.get('AI_ADMIN_JUDGE_MODEL', 'qwen-judge')
JUDGE_API_KEY = os.environ.get('AI_ADMIN_JUDGE_API_KEY', 'drishti')
# How many frames the judge looks at at the same time. vLLM batches them on the GPU.
# The first number is for a whole GPU, the second for a 12 GB share.
SLOTS_FULL = _int('AI_ADMIN_SLOTS_FULL', 8)
# A 12 GB share has room for about 9,200 tokens in total, which is two frames at a time.
SLOTS_SHARED = _int('AI_ADMIN_SLOTS_SHARED', 2)
# How many pictures vLLM takes in one conversation (its --limit-mm-per-prompt).
QWEN_MAX_IMAGES = _int('AI_ADMIN_QWEN_MAX_IMAGES', 6)
# How many of them the tools may send back for one frame. One is the frame itself.
JUDGE_TOOL_PICTURES = max(0, QWEN_MAX_IMAGES - 1)
# How many times the judge may use a tool for one frame before it must give its verdict.
TOOL_ROUNDS = _int('AI_ADMIN_TOOL_ROUNDS', 3)
# The longest side of a picture sent to the judge, in pixels. Bigger pictures are scaled down.
JUDGE_IMAGE_SIDE = _int('AI_ADMIN_JUDGE_IMAGE_SIDE', 1024)
JUDGE_TIMEOUT = _int('AI_ADMIN_JUDGE_TIMEOUT', 120)

# ---------------------------------------------------------------- judge container (controller.py)

QWEN_CONTAINER = os.environ.get('AI_ADMIN_QWEN_CONTAINER', 'drishti-qwen')
QWEN_IMAGE = os.environ.get('AI_ADMIN_QWEN_IMAGE', 'vllm/vllm-openai:v0.35.0')
QWEN_MODEL = os.environ.get('AI_ADMIN_QWEN_MODEL', 'Qwen/Qwen3-VL-4B-Instruct')
# fp16 weights.
QWEN_DTYPE = os.environ.get('AI_ADMIN_QWEN_DTYPE', 'half')
# How vLLM reads tool calls out of the model's text. Qwen writes them the "hermes" way.
QWEN_TOOL_PARSER = os.environ.get('AI_ADMIN_QWEN_TOOL_PARSER', 'hermes')
QWEN_MAX_TOKENS = _int('AI_ADMIN_QWEN_MAX_MODEL_LEN', 16384)
# The same on a share of a card. Measured on a 12 GB share of an RTX A5000: the model
# takes 8.4 GB, and what is left holds about 9,200 tokens. One frame with three tool
# rounds needs about 6,500.
QWEN_MAX_TOKENS_SHARED = _int('AI_ADMIN_QWEN_MAX_MODEL_LEN_SHARED', 8192)
QWEN_NETWORK = os.environ.get('AI_ADMIN_QWEN_NETWORK', 'drishti-network')
# A docker volume that keeps the downloaded model, so it is downloaded only once.
QWEN_CACHE_VOLUME = os.environ.get('AI_ADMIN_QWEN_CACHE_VOLUME', 'drishti-qwen-cache')
# A GPU with less memory in use than this (MB) is free: the judge takes the whole card.
GPU_FREE_MB = _int('AI_ADMIN_GPU_FREE_MB', 1500)
# The size of the share (MB) the judge takes on a card that something else also uses.
GPU_SHARE_MB = _int('AI_ADMIN_GPU_SHARE_MB', 12288)
# How much of a whole card the judge takes.
GPU_FULL_FRACTION = _float('AI_ADMIN_GPU_FULL_FRACTION', 0.92)
# Seconds the model may take to load (the first start also downloads about 9 GB).
QWEN_START_TIMEOUT = _int('AI_ADMIN_QWEN_START_TIMEOUT', 1800)

# ---------------------------------------------------------------- worker

# Frames loaded per pass. Bigger = more frames in flight, more memory.
WINDOW = _int('AI_ADMIN_WINDOW', 48)
# Seconds of live-view events to keep.
EVENT_KEEP_SECONDS = _int('AI_ADMIN_EVENT_KEEP_SECONDS', 1800)
# Guardrail: when more than this share of the last LIVE_WATCH live decisions of a project
# are flags, the AI admin pauses its live work on that project.
LIVE_WATCH = _int('AI_ADMIN_LIVE_WATCH', 200)
LIVE_MAX_FLAG_SHARE = _float('AI_ADMIN_LIVE_MAX_FLAG_SHARE', 0.6)
