"""Chaos monkey for the Drishti load test stack (Netflix Simian Army style).

While a load test runs, it waits a random time, picks one attack, runs it, then measures how
long the API takes to answer again. Every attack and recovery time goes to events.jsonl.

Attacks:
  kill_worker     kill -9 one gunicorn worker (Chaos Monkey: an instance dies)
  restart_backend restart the whole backend container
  kill_db_conns   cut every database connection (pg_terminate_backend)
  pause_db        freeze the database for a few seconds (docker pause), like a network split
  latency         Latency Monkey: 200-2000 ms extra on 30% of requests for a while
  errors          Error Monkey: 5% of requests answer 500/503 for a while
  slow_db         every 5th request waits 0.5 s inside the database for a while
  db_drop         5% of requests lose their database connection for a while

Safety: it only touches containers labelled com.docker.compose.project=drishti-loadtest.
It refuses anything else, so the real stack can't be hit by mistake.

    python chaos_monkey.py --duration 600 --every 45 90 --out results/x/events.jsonl
"""

import argparse
import json
import os
import random
import subprocess
import time
import urllib.request

PROJECT = 'drishti-loadtest'
HERE = os.path.dirname(os.path.abspath(__file__))
CHAOS_FILE = os.path.join(HERE, 'chaos', 'chaos.json')
API = os.environ.get('LT_HOST', 'http://127.0.0.1:8100')


def sh(*args, check=True):
    return subprocess.run(args, check=check, capture_output=True, text=True).stdout.strip()


def container(service):
    """Container id of a service of THIS project only."""
    cid = sh('docker', 'ps', '-q', '--filter', f'label=com.docker.compose.project={PROJECT}',
             '--filter', f'label=com.docker.compose.service={service}')
    if not cid or '\n' in cid:
        raise SystemExit(f'Could not find exactly one {service} container of project {PROJECT}. Refusing.')
    label = sh('docker', 'inspect', '-f', '{{ index .Config.Labels "com.docker.compose.project" }}', cid)
    if label != PROJECT:
        raise SystemExit(f'Container {cid} is not part of {PROJECT}. Refusing.')
    return cid


def api_ok():
    try:
        with urllib.request.urlopen(f'{API}/api/desktop/latest/', timeout=3) as r:
            return r.status < 500
    except urllib.error.HTTPError as e:
        return e.code < 500
    except Exception:
        return False


def wait_recovery(started, limit=180):
    while time.time() - started < limit:
        if api_ok():
            return round(time.time() - started, 2)
        time.sleep(0.25)
    return None


def set_faults(seconds, **faults):
    os.makedirs(os.path.dirname(CHAOS_FILE), exist_ok=True)
    tmp = CHAOS_FILE + '.tmp'
    with open(tmp, 'w') as f:
        json.dump(dict(faults, until=time.time() + seconds), f)
    os.replace(tmp, CHAOS_FILE)


def clear_faults():
    set_faults(0)


# ---------- attacks. Each returns details for the log. ----------

def kill_worker():
    b = container('backend')
    # Children of the gunicorn master (pid 1) are the workers.
    pids = sh('docker', 'exec', b, 'sh', '-c', 'for p in /proc/[0-9]*; do [ "$(cut -d" " -f4 $p/stat)" = 1 ] && basename $p; done').split()
    pid = random.choice(pids)
    # The slim Python image has no kill binary, so send the signal from Python.
    sh('docker', 'exec', b, 'python', '-c', f'import os; os.kill({int(pid)}, 9)')
    return {'pid': pid, 'workers': len(pids)}


def restart_backend():
    sh('docker', 'restart', '-t', '5', container('backend'))
    return {}


def kill_db_conns():
    n = sh('docker', 'exec', container('db'), 'psql', '-U', 'postgres', '-d', 'drishti_loadtest', '-Atc',
           "select count(pg_terminate_backend(pid)) from pg_stat_activity where datname='drishti_loadtest' and pid<>pg_backend_pid()")
    return {'killed': int(n or 0)}


def pause_db():
    secs = random.choice([3, 5, 10])
    db = container('db')
    sh('docker', 'pause', db)
    try:
        time.sleep(secs)
    finally:
        sh('docker', 'unpause', db)
    return {'seconds': secs}


def latency():
    secs = random.choice([30, 60])
    set_faults(secs, latency_p=0.3, latency_ms=[200, 2000])
    return {'seconds': secs}


def errors():
    secs = random.choice([30, 60])
    set_faults(secs, error_p=0.05)
    return {'seconds': secs}


def slow_db():
    secs = random.choice([30, 60])
    set_faults(secs, db_sleep_p=0.2, db_sleep_ms=500)
    return {'seconds': secs}


def db_drop():
    secs = 30
    set_faults(secs, db_drop_p=0.05)
    return {'seconds': secs}


ATTACKS = {f.__name__: f for f in [kill_worker, restart_backend, kill_db_conns, pause_db, latency, errors, slow_db, db_drop]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--duration', type=float, default=600)
    ap.add_argument('--every', type=float, nargs=2, default=[45, 90], metavar=('MIN', 'MAX'))
    ap.add_argument('--attacks', default=','.join(ATTACKS))
    ap.add_argument('--warmup', type=float, default=30)
    ap.add_argument('--out', default=os.path.join(HERE, 'results', 'latest', 'events.jsonl'))
    a = ap.parse_args()

    names = [n for n in a.attacks.split(',') if n]
    for n in names:
        if n not in ATTACKS:
            raise SystemExit(f'Unknown attack {n}. Choose from {",".join(ATTACKS)}')
    container('backend'), container('db')  # fail early if the stack is not ours or not up
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    clear_faults()

    end = time.time() + a.duration
    time.sleep(a.warmup)
    # Go through every attack once in random order, then repeat. So a short run still
    # covers all of them.
    order = []
    with open(a.out, 'a') as log:
        while time.time() < end:
            if not order:
                order = random.sample(names, len(names))
            name = order.pop()
            t0 = time.time()
            ev = {'t': round(t0, 3), 'attack': name}
            try:
                ev.update(ATTACKS[name]())
                ev['recovery_s'] = wait_recovery(t0)
            except Exception as e:  # keep going, but log it
                ev['error'] = str(e)
            print(json.dumps(ev), flush=True)
            log.write(json.dumps(ev) + '\n')
            log.flush()
            time.sleep(max(0, min(random.uniform(*a.every), end - time.time())))
    clear_faults()


if __name__ == '__main__':
    main()
