"""Fault injection for load tests (Latency Monkey and Error Monkey style).

This middleware is only installed when the DRISHTI_CHAOS_FILE environment variable is set
(see settings.py). Only the load test stack in loadtest/ sets it. Normal and production
servers never load this file.

The chaos monkey (loadtest/chaos_monkey.py) writes a small JSON file. This middleware reads
it at most once a second, so faults can be turned on and off while the server runs:

    {
      "until": 1767000000,          # unix time. Faults stop after this.
      "paths": ["/api/images/"],    # only requests whose path starts with one of these
      "latency_ms": [200, 2000],    # add a random delay in this range
      "latency_p": 0.3,             # to this share of requests
      "error_p": 0.05,              # answer 500 or 503 to this share of requests
      "db_sleep_ms": 500,           # run pg_sleep before the view, to fake a slow database
      "db_sleep_p": 0.2,
      "db_drop_p": 0.05             # close the database connection before the view
    }
"""

import json
import os
import random
import time

from django.db import connection
from django.http import JsonResponse

_cache = {'checked': 0.0, 'mtime': None, 'cfg': {}}


def _config():
    path = os.environ.get('DRISHTI_CHAOS_FILE', '')
    now = time.time()
    if now - _cache['checked'] < 1.0:
        return _cache['cfg']
    _cache['checked'] = now
    try:
        mtime = os.path.getmtime(path)
        if mtime != _cache['mtime']:
            with open(path) as f:
                _cache['cfg'] = json.load(f)
            _cache['mtime'] = mtime
    except (OSError, ValueError):
        _cache['cfg'] = {}
        _cache['mtime'] = None
    return _cache['cfg']


class ChaosMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        cfg = _config()
        if not cfg or time.time() > cfg.get('until', 0):
            return self.get_response(request)
        paths = cfg.get('paths') or ['/api/']
        if not any(request.path.startswith(p) for p in paths):
            return self.get_response(request)

        if random.random() < cfg.get('latency_p', 0):
            lo, hi = cfg.get('latency_ms', [0, 0])
            time.sleep(random.uniform(lo, hi) / 1000)

        if random.random() < cfg.get('error_p', 0):
            code = random.choice([500, 503])
            return JsonResponse({'error': f'chaos: injected {code}'}, status=code)

        if random.random() < cfg.get('db_drop_p', 0):
            connection.close()

        if random.random() < cfg.get('db_sleep_p', 0):
            with connection.cursor() as c:
                c.execute('SELECT pg_sleep(%s)', [cfg.get('db_sleep_ms', 0) / 1000])

        return self.get_response(request)
