"""Benchmark one scaling step and record it in the scaling log.

Run it after every fix:

    python bench.py run "select-for-update-self" --note "Lock only the image row in save_annotations"
    python bench.py run "silk-off" --note "..." --quick      # stress run only (~4 min)

What it does:
1. Saves exactly what changed in the code since the last step (a patch file), plus the
   server settings, in steps/<NN>-<name>/.
2. Restarts the test backend so it runs the current code, then runs the same suite as every
   other step (full: stress 3 min, morning rush 4 min, chaos 6 min. --quick: stress only).
3. Pulls the key numbers out of each run, appends them to scaling_log.jsonl and rebuilds
   SCALING_LOG.md: every step next to the baseline and the step before, plus a
   "resume numbers" section.

Other commands:
    python bench.py import <name> --note "..." --runs results/<dir> ...   # add old runs as a step
    python bench.py report                                                # rebuild SCALING_LOG.md

It never commits anything. It snapshots the working tree into git objects with a temporary
index (no commit, no branch, your staging area is untouched), only to diff between steps.
"""

import argparse
import csv
import datetime as dt
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
LOG_JSONL = os.path.join(HERE, 'scaling_log.jsonl')
LOG_MD = os.path.join(HERE, 'SCALING_LOG.md')
STEPS = os.path.join(HERE, 'steps')

# Code that can change the numbers. loadtest/ files are tracked to spot test tool changes.
TRACKED = ['backend', 'desktop/src', 'frontend/src', 'loadtest/docker-compose.yml',
           'loadtest/locustfile.py', 'loadtest/profile.json', 'loadtest/chaos_monkey.py']
TOOL_FILES = ('loadtest/locustfile.py', 'loadtest/profile.json', 'loadtest/chaos_monkey.py')

SUITES = {
    'quick': [('stress', ['--users', '25', '--time', '3m', '--pace', '0'])],
    'full': [
        ('stress', ['--users', '25', '--time', '3m', '--pace', '0']),
        ('rush', ['--users', '25', '--time', '4m', '--pace', '1', '--offline-download', '0.5']),
        ('chaos', ['--users', '25', '--time', '6m', '--pace', '0.25', '--chaos']),
    ],
}
KEY_REQUESTS = ['save_annotations', 'image_detail', 'image_file', 'my_work', 'batch_stats',
                'offline_dl_detail', 'offline_dl_file']


def sh(*args, cwd=REPO, env=None, check=True):
    return subprocess.run(args, cwd=cwd, env=env, check=check, capture_output=True, text=True).stdout


# ---------------------------------------------------------------- code snapshots

def snapshot_tree():
    """Tree id of the tracked paths as they are on disk now. Uses a throwaway index."""
    idx = os.path.join(HERE, '.bench-index')
    env = dict(os.environ, GIT_INDEX_FILE=idx)
    try:
        sh('git', 'read-tree', 'HEAD', env=env)
        sh('git', 'add', '-A', '--', *[p for p in TRACKED if os.path.exists(os.path.join(REPO, p))], env=env)
        return sh('git', 'write-tree', env=env).strip()
    finally:
        if os.path.exists(idx):
            os.remove(idx)


def diff_trees(a, b, stat=False):
    args = ['git', 'diff', '--stat' if stat else '--patch', a, b, '--', *TRACKED]
    return sh(*args)


def changed_files(a, b):
    return [f for f in sh('git', 'diff', '--name-only', a, b, '--', *TRACKED).split('\n') if f]


# ---------------------------------------------------------------- metrics

def num(x, d=0.0):
    try:
        return float(x)
    except (TypeError, ValueError):
        return d


def metrics(run_dir):
    run_dir = os.path.join(HERE, run_dir) if not os.path.isabs(run_dir) else run_dir
    m = {'dir': os.path.relpath(run_dir, HERE)}
    meta_path = os.path.join(run_dir, 'meta.json')
    if os.path.exists(meta_path):
        meta = json.load(open(meta_path))
        m['meta'] = {k: meta.get(k) for k in ('name', 'annotators', 'admins', 'time', 'pace', 'chaos', 'offline_download')}
    with open(os.path.join(run_dir, 'stats_stats.csv')) as f:
        rows = {r['Name']: r for r in csv.DictReader(f)}
    agg = rows.get('Aggregated', {})
    n = num(agg.get('Request Count'))
    m['total'] = {
        'requests': int(n), 'rps': round(num(agg.get('Requests/s')), 2),
        'error_pct': round(100 * num(agg.get('Failure Count')) / n, 2) if n else 0,
        'p50': num(agg.get('50%')), 'p95': num(agg.get('95%')), 'p99': num(agg.get('99%')),
    }
    m['requests'] = {}
    for name in KEY_REQUESTS:
        r = rows.get(name)
        if r:
            c = num(r['Request Count'])
            m['requests'][name] = {
                'count': int(c), 'rps': round(num(r['Requests/s']), 2),
                'error_pct': round(100 * num(r['Failure Count']) / c, 2) if c else 0,
                'p50': num(r['50%']), 'p95': num(r['95%']), 'p99': num(r['99%']), 'max': round(num(r['Max Response Time'])),
            }
    cpu, mem, db = [], [], []
    ds = os.path.join(run_dir, 'docker_stats.csv')
    if os.path.exists(ds):
        for r in csv.DictReader(open(ds)):
            if 'backend' in r['name']:
                cpu.append(num(r['cpu']))
                mem.append(num(r['mem_mib']))
            elif r['name'].endswith('db-1'):
                db.append(num(r['cpu']))
    if cpu:
        m['backend_cpu_avg'] = round(sum(cpu) / len(cpu) / 100, 2)   # cores
        m['backend_cpu_max'] = round(max(cpu) / 100, 2)
        m['backend_mem_max_mib'] = round(max(mem))
        # Work done per CPU core: requests per second for each busy core.
        if m['backend_cpu_avg'] > 0:
            m['rps_per_core'] = round(m['total']['rps'] / m['backend_cpu_avg'], 1)
    if db:
        m['db_cpu_avg'] = round(sum(db) / len(db) / 100, 2)
    summ = open(os.path.join(run_dir, 'summary.md')).read() if os.path.exists(os.path.join(run_dir, 'summary.md')) else ''
    checked = re.search(r'confirmed save: (\d+)', summ)
    bad = re.search(r'\*\*(\d+) images do not match', summ)
    m['data_check'] = {'images': int(checked.group(1)) if checked else 0, 'mismatches': int(bad.group(1)) if bad else 0}
    ev = os.path.join(run_dir, 'events.jsonl')
    if os.path.exists(ev):
        m['chaos'] = [{k: e.get(k) for k in ('attack', 'recovery_s', 'error')} for e in map(json.loads, open(ev))]
    top = os.path.join(run_dir, 'pg_top.txt')
    if os.path.exists(top):
        first = open(top).readline().split(' | ')
        if len(first) >= 5:
            m['top_sql'] = {'total_ms': num(first[0]), 'calls': num(first[1]), 'mean_ms': num(first[2]), 'query': first[4].strip()[:120]}
    return m


# ---------------------------------------------------------------- log

def load_steps():
    if not os.path.exists(LOG_JSONL):
        return []
    return [json.loads(line) for line in open(LOG_JSONL) if line.strip()]


def add_step(step):
    with open(LOG_JSONL, 'a') as f:
        f.write(json.dumps(step) + '\n')


def step_dir(index, name):
    d = os.path.join(STEPS, f'{index:02d}-{name}')
    os.makedirs(d, exist_ok=True)
    return d


def record_code(d, steps, tree):
    prev_tree = steps[-1]['tree'] if steps else sh('git', 'rev-parse', 'HEAD^{tree}').strip()
    head = sh('git', 'rev-parse', '--short', 'HEAD').strip()
    patch = diff_trees(prev_tree, tree)
    open(os.path.join(d, 'code.patch'), 'w').write(patch)
    files = changed_files(prev_tree, tree)
    env_file = os.path.join(HERE, '.env')
    settings = open(env_file).read() if os.path.exists(env_file) else ''
    open(os.path.join(d, 'loadtest.env'), 'w').write(settings)
    tool_changed = [f for f in files if f in TOOL_FILES]
    return {'git_head': head, 'tree': tree, 'files_changed': files, 'diffstat': diff_trees(prev_tree, tree, stat=True).strip(),
            'tool_changed': tool_changed, 'loadtest_env': settings.strip()}


def restart_backend():
    print('>> Restarting the test backend so it runs the current code')
    sh('docker', 'compose', 'up', '-d', '--force-recreate', 'backend', cwd=HERE)
    import time
    import urllib.request
    for _ in range(120):
        try:
            urllib.request.urlopen('http://127.0.0.1:8100/api/desktop/latest/', timeout=2)
            return
        except urllib.error.HTTPError:
            return
        except Exception:
            time.sleep(1)
    raise SystemExit('Backend did not come up. Check: docker compose logs backend')


def cmd_run(a):
    steps = load_steps()
    tree = snapshot_tree()
    index = len(steps)
    d = step_dir(index, a.name)
    step = {'index': index, 'name': a.name, 'note': a.note, 'date': dt.datetime.now().isoformat(timespec='minutes'),
            'suite': 'quick' if a.quick else 'full', 'runs': {}}
    step.update(record_code(d, steps, tree))
    if step['tool_changed']:
        print(f">> WARNING: the test tool changed ({', '.join(step['tool_changed'])}). Numbers may not compare 1:1.")
    restart_backend()
    for label, args in SUITES[step['suite']]:
        print(f'>> {label}')
        out = subprocess.run(['./run.sh', f'step{index:02d}-{a.name}-{label}', *args, '--reset-data'],
                             cwd=HERE, capture_output=True, text=True)
        last = [line for line in out.stdout.strip().split('\n') if line.endswith('summary.md')]
        if not last:
            print(out.stdout[-2000:], out.stderr[-2000:], file=sys.stderr)
            raise SystemExit(f'{label} run failed')
        step['runs'][label] = metrics(os.path.dirname(last[-1]))
    add_step(step)
    json.dump(step, open(os.path.join(d, 'metrics.json'), 'w'), indent=2)
    build_report()
    print(f'>> Logged step {index}: {LOG_MD}')


def cmd_import(a):
    steps = load_steps()
    index = len(steps)
    d = step_dir(index, a.name)
    step = {'index': index, 'name': a.name, 'note': a.note, 'date': a.date or dt.datetime.now().isoformat(timespec='minutes'),
            'suite': 'imported', 'runs': {}}
    step.update(record_code(d, steps, a.tree or snapshot_tree()))
    for item in a.runs:
        label, path = item.split('=', 1)
        step['runs'][label] = metrics(path)
    add_step(step)
    json.dump(step, open(os.path.join(d, 'metrics.json'), 'w'), indent=2)
    build_report()
    print(f'>> Imported step {index}')


# ---------------------------------------------------------------- report

def get(m, *path):
    for p in path:
        if not isinstance(m, dict) or p not in m:
            return None
        m = m[p]
    return m


def change(new, old, lower_is_better):
    if new is None or old in (None, 0):
        return ''
    if lower_is_better:
        if new <= old:
            return f' ({(old - new) / old * 100:.0f}% lower)'
        return f' ({(new - old) / old * 100:.0f}% higher)'
    return f' ({new / old:.1f}x)'


ROWS = [
    ('Requests/s', ('total', 'rps'), False, ''),
    ('Saves/s', ('requests', 'save_annotations', 'rps'), False, ''),
    ('Save p50', ('requests', 'save_annotations', 'p50'), True, ' ms'),
    ('Save p95', ('requests', 'save_annotations', 'p95'), True, ' ms'),
    ('Save p99', ('requests', 'save_annotations', 'p99'), True, ' ms'),
    ('Image detail p95', ('requests', 'image_detail', 'p95'), True, ' ms'),
    ('Image file p95', ('requests', 'image_file', 'p95'), True, ' ms'),
    ('My Work p95', ('requests', 'my_work', 'p95'), True, ' ms'),
    ('Batch stats p95', ('requests', 'batch_stats', 'p95'), True, ' ms'),
    ('Offline download detail p95', ('requests', 'offline_dl_detail', 'p95'), True, ' ms'),
    ('Errors', ('total', 'error_pct'), True, ' %'),
    ('Backend CPU avg', ('backend_cpu_avg',), True, ' cores'),
    ('Requests/s per CPU core', ('rps_per_core',), False, ''),
    ('DB CPU avg', ('db_cpu_avg',), True, ' cores'),
]


def fmt(v, unit):
    if v is None:
        return '-'
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return f'{v}{unit}'


def find_baseline(steps):
    for s in steps:
        if s.get('baseline'):
            return s
    return steps[0] if steps else None


def build_report():
    steps = load_steps()
    if not steps:
        return
    base = find_baseline(steps)
    out = ['# Scaling log', '',
           'Personal record of the scaling work on Drishti. Each step is one change, benchmarked',
           'with the same suite (loadtest/bench.py). Not in git.', '',
           'Setup: 25 desktop-app annotators + 2 admins, one batch of 18k images, prod gunicorn',
           '(8 workers x 8 threads), Postgres 14, test stack in loadtest/ on this laptop.', '']

    # Overview on the stress run: the run that shows capacity.
    out += ['## Overview (stress run: 25 annotators, no waiting)', '',
            '| # | Step | Date | Saves/s | Save p95 | Image detail p95 | Errors | Backend CPU | Req/s per core |',
            '|---|---|---|---|---|---|---|---|---|']
    for s in steps:
        r = s['runs'].get('stress', {})
        out.append(f"| {s['index']} | {s['name']} | {s['date'][:10]} | {fmt(get(r, 'requests', 'save_annotations', 'rps'), '')} | "
                   f"{fmt(get(r, 'requests', 'save_annotations', 'p95'), ' ms')} | {fmt(get(r, 'requests', 'image_detail', 'p95'), ' ms')} | "
                   f"{fmt(get(r, 'total', 'error_pct'), ' %')} | {fmt(get(r, 'backend_cpu_avg'), '')} | {fmt(get(r, 'rps_per_core'), '')} |")
    out.append('')

    # Resume numbers: first step vs latest, stress run.
    last = steps[-1]
    b, l = base['runs'].get('stress'), last['runs'].get('stress')
    if b and l and base is not last:
        out += [f"## Resume numbers ({base['name']} -> {last['name']}, stress run)", '']
        lines = []
        for label, path, lower, unit in ROWS:
            ov, nv = get(b, *path), get(l, *path)
            if ov is None or nv is None or ov == nv:
                continue
            if ov > 0:
                worse = (nv > ov) if lower else (nv < ov)
                lines.append(f"- {label}: {fmt(ov, unit)} -> {fmt(nv, unit)}{change(nv, ov, lower)}{'  **worse**' if worse else ''}")
        out += lines + ['', 'Check the data check and errors before quoting a number. A faster but less correct',
                        'system is not an improvement.', '']

    # Each step in detail.
    out += ['## Steps', '']
    prev = None
    for s in steps:
        out += [f"### {s['index']}. {s['name']} ({s['date']})", '']
        if s.get('note'):
            out += [s['note'], '']
        if s.get('files_changed'):
            out += [f"Code changed ({len(s['files_changed'])} files, patch in `steps/{s['index']:02d}-{s['name']}/code.patch`):", '',
                    '```', s.get('diffstat', ''), '```', '']
        else:
            out += ['No code change from the step before.', '']
        if s.get('tool_changed'):
            out += [f"**Test tool changed** ({', '.join(s['tool_changed'])}). Compare with care.", '']
        if s.get('loadtest_env'):
            out += ['Test stack settings (loadtest/.env):', '', '```', s['loadtest_env'], '```', '']
        for label, r in s['runs'].items():
            meta = r.get('meta', {})
            out += [f"**{label}** ({meta.get('time', '?')}, pace {meta.get('pace', '?')}, results `{r['dir']}`)", '',
                    '| Metric | This step | vs previous | vs baseline |', '|---|---|---|---|']
            pr = prev['runs'].get(label) if prev else None
            # Baseline: the first step that has this kind of run.
            first = next((x for x in steps if label in x['runs']), None)
            br = first['runs'][label] if first and first is not s else None
            for name, path, lower, unit in ROWS:
                v = get(r, *path)
                if v is None:
                    continue
                pv = get(pr, *path) if pr else None
                bv = get(br, *path) if br else None
                out.append(f"| {name} | {fmt(v, unit)} | {fmt(pv, unit)}{change(v, pv, lower)} | {fmt(bv, unit)}{change(v, bv, lower)} |")
            dc = r.get('data_check', {})
            out.append('')
            out.append(f"Data check: {dc.get('images', 0)} images checked, {dc.get('mismatches', 0)} mismatches.")
            if r.get('chaos'):
                parts = [f"{c['attack']} {('failed: ' + c['error'][:40]) if c.get('error') else str(c.get('recovery_s')) + ' s'}" for c in r['chaos']]
                out.append(f"Chaos recovery: {'; '.join(parts)}.")
            if r.get('top_sql'):
                t = r['top_sql']
                out.append(f"Top SQL: {t['calls']:.0f} calls, {t['mean_ms']} ms mean: `{t['query'][:90]}...`")
            out.append('')
        prev = s
    open(LOG_MD, 'w').write('\n'.join(out))


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    r = sub.add_parser('run')
    r.add_argument('name')
    r.add_argument('--note', default='')
    r.add_argument('--quick', action='store_true')
    i = sub.add_parser('import')
    i.add_argument('name')
    i.add_argument('--note', default='')
    i.add_argument('--date')
    i.add_argument('--tree', help='git tree id of the code for this step (default: now)')
    i.add_argument('--runs', nargs='+', required=True, help='label=results/<dir>')
    sub.add_parser('report')
    a = ap.parse_args()
    {'run': cmd_run, 'import': cmd_import, 'report': lambda _: build_report()}[a.cmd](a)


if __name__ == '__main__':
    main()
