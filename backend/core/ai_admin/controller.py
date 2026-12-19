"""Starts and stops the judge model (Qwen on vLLM) in its own docker container.

Only the AI admin worker uses this. It talks to docker through the docker socket, which is
powerful access, so this file touches exactly one container: the one named
config.QWEN_CONTAINER that carries the label below. It never lists, stops or removes
anything else.

GPU rule, decided once at each start (vLLM cannot grow or shrink later):
  1. a card that nothing uses: the judge takes the whole card,
  2. else a card with at least 12 GB free: the judge takes a 12 GB share of it,
  3. else it does not start, and the page says which jobs hold the cards.
"""
import os
import urllib.error
import urllib.request

from . import config

LABEL = 'drishti.ai_admin'
LABEL_VALUE = 'judge'


class ControllerError(Exception):
    pass


def pick_gpu(gpus, training=None):
    """Choose a card. Returns (index, mode, fraction, '') or (None, '', 0, why not).

    gpus:     [{'index', 'memory_used', 'memory_total'}] in MB, from nvidia-smi
    training: {gpu index: 'what runs there'} for cards a training run holds
    """
    training = training or {}
    if not gpus:
        return None, '', 0.0, 'This server has no GPU that the AI admin can see.'
    free_cards = [g for g in gpus if g['index'] not in training and g['memory_used'] < config.GPU_FREE_MB]
    if free_cards:
        return free_cards[0]['index'], 'full', config.GPU_FULL_FRACTION, ''
    need = config.GPU_SHARE_MB
    # Leave a little room, so that the other program on the card does not run out.
    roomy = [g for g in gpus if g['memory_total'] - g['memory_used'] >= need + 500]
    if roomy:
        best = max(roomy, key=lambda g: g['memory_total'] - g['memory_used'])
        return best['index'], 'shared', round(need / best['memory_total'], 3), ''
    lines = []
    for g in gpus:
        holder = training.get(g['index'], 'another program')
        lines.append(f"GPU {g['index']}: {g['memory_total'] - g['memory_used']} MB free ({holder})")
    return None, '', 0.0, (f'No GPU has {need} MB free. ' + '. '.join(lines) + '. '
                           'The judge starts by itself when a card has room.')


def command(fraction, shared=False):
    """The arguments of "vllm serve" for the judge model.

    On a share of a card there is little memory left after the model itself, so the
    longest conversation is shorter there. vLLM refuses to start when it does not fit.
    """
    return [
        '--model', config.QWEN_MODEL,
        '--served-model-name', config.JUDGE_MODEL,
        '--dtype', config.QWEN_DTYPE,
        '--gpu-memory-utilization', str(fraction),
        '--max-model-len', str(config.QWEN_MAX_TOKENS_SHARED if shared else config.QWEN_MAX_TOKENS),
        # One frame, plus the pictures the tools send back. No video.
        '--limit-mm-per-prompt', '{"image": %d, "video": 0}' % config.QWEN_MAX_IMAGES,
        '--enable-auto-tool-choice',
        '--tool-call-parser', config.QWEN_TOOL_PARSER,
        '--api-key', config.JUDGE_API_KEY,
        '--host', '0.0.0.0', '--port', '8000',
    ]


class Controller:
    def __init__(self):
        self._client = None

    def client(self):
        if self._client is None:
            try:
                import docker
                self._client = docker.from_env()
            except Exception as e:
                raise ControllerError(f'Docker is not reachable from the AI admin worker ({type(e).__name__}: {e}).')
        return self._client

    def _container(self):
        import docker
        try:
            container = self.client().containers.get(config.QWEN_CONTAINER)
        except docker.errors.NotFound:
            return None
        except Exception as e:
            raise ControllerError(f'Docker did not answer ({type(e).__name__}: {e}).')
        if (container.labels or {}).get(LABEL) != LABEL_VALUE:
            raise ControllerError(
                f'A container named "{config.QWEN_CONTAINER}" exists, but the AI admin did not make it. '
                f'Remove or rename it by hand.')
        return container

    def state(self):
        """'missing', 'running' or 'exited'."""
        container = self._container()
        if container is None:
            return 'missing'
        return 'running' if container.status in ('running', 'created', 'restarting') else 'exited'

    def start(self, gpu_index, fraction, shared=False):
        """Make and start the container on one GPU. An old one is removed first."""
        import docker
        self.stop()
        environment = {}
        # Only needed for models that ask for a Hugging Face login.
        if os.environ.get('HF_TOKEN'):
            environment['HF_TOKEN'] = os.environ['HF_TOKEN']
        try:
            self.client().containers.run(
                config.QWEN_IMAGE, command(fraction, shared), name=config.QWEN_CONTAINER, detach=True,
                labels={LABEL: LABEL_VALUE},
                device_requests=[docker.types.DeviceRequest(device_ids=[str(gpu_index)], capabilities=[['gpu']])],
                network=config.QWEN_NETWORK,
                volumes={config.QWEN_CACHE_VOLUME: {'bind': '/root/.cache/huggingface', 'mode': 'rw'}},
                environment=environment,
                # PyTorch shares memory between its processes. Docker's default is too small.
                ipc_mode='host',
                log_config=docker.types.LogConfig(type='json-file', config={'max-size': '50m', 'max-file': '3'}))
        except Exception as e:
            raise ControllerError(f'The judge container did not start ({type(e).__name__}: {e}).'[:600])

    def stop(self):
        container = self._container()
        if container is None:
            return
        try:
            container.stop(timeout=20)
        except Exception:
            pass
        try:
            container.remove(force=True)
        except Exception as e:
            raise ControllerError(f'The judge container could not be removed ({type(e).__name__}: {e}).')

    def last_log(self, lines=15):
        try:
            container = self._container()
            return container.logs(tail=lines).decode(errors='replace') if container else ''
        except Exception:
            return ''

    def healthy(self):
        """True when the model is loaded and answers."""
        url = config.JUDGE_URL.rsplit('/v1', 1)[0] + '/health'
        try:
            with urllib.request.urlopen(url, timeout=5) as response:
                return response.status == 200
        except (urllib.error.URLError, OSError, ValueError):
            return False
