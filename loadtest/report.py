"""Turn one run folder into summary.md.

Reads: locust CSVs (stats_stats.csv, stats_stats_history.csv), docker_stats.csv,
pg_top.txt, events.jsonl (chaos) and acked_saves.json. Also checks data: every save the
server said "200" to must be in the database with the same number of boxes.

    python report.py results/<run>
"""

import csv
import json
import os
import sys
from collections import defaultdict

import psycopg2

DSN = os.environ.get('LT_DB_DSN', 'host=127.0.0.1 port=55432 user=postgres dbname=drishti_loadtest')


def read_csv(path):
    if not os.path.exists(path):
        return []
    with open(path) as f:
        return list(csv.DictReader(f))


def num(x, d=0):
    try:
        return float(x)
    except (TypeError, ValueError):
        return d


def check_data(run):
    path = os.path.join(run, 'acked_saves.json')
    if not os.path.exists(path):
        return 'No save log found.', 0
    acked = json.load(open(path))
    sure = {int(k): v for k, v in acked.items() if v is not None}
    unsure = sum(1 for v in acked.values() if v is None)
    if not sure:
        return 'No confirmed saves.', 0
    with psycopg2.connect(DSN) as c, c.cursor() as cur:
        cur.execute('select image_id, count(*) from annotations where image_id = any(%s) group by image_id', (list(sure),))
        db = dict(cur.fetchall())
    bad = [(i, n, db.get(i, 0)) for i, n in sure.items() if db.get(i, 0) != n]
    lines = [f'- Images with a confirmed save: {len(sure)}. Images skipped because a save failed or timed out: {unsure}.']
    if bad:
        lines.append(f'- **{len(bad)} images do not match** (image, boxes the client was told were saved, boxes in DB):')
        lines += [f'  - {i}: {n} vs {d}' for i, n, d in bad[:20]]
    else:
        lines.append('- All match. No confirmed save was lost.')
    lines += check_batch_counters()
    return '\n'.join(lines), len(bad)


def check_batch_counters():
    """The stored batch counters must equal a real count of the images."""
    q = """select b.name, b.annotated_images, b.verified_images,
                  count(i.id) filter (where i.is_active and i.status in ('annotated','verified')),
                  count(i.id) filter (where i.is_active and i.status = 'verified')
           from batches b left join images i on i.batch_id = b.id
           where not b.is_deleted group by b.id order by b.name"""
    with psycopg2.connect(DSN) as c, c.cursor() as cur:
        cur.execute(q)
        rows = cur.fetchall()
    off = [r for r in rows if (r[1], r[2]) != (r[3], r[4])]
    if not off:
        return [f'- Batch counters: all {len(rows)} batches match a real count.']
    out = [f'- **Batch counters off in {len(off)} batches** (batch, stored annotated/verified, real annotated/verified):']
    out += [f'  - {n}: {a}/{v} vs {ra}/{rv}' for n, a, v, ra, rv in off[:20]]
    return out


def main(run):
    out = []
    meta = json.load(open(os.path.join(run, 'meta.json'))) if os.path.exists(os.path.join(run, 'meta.json')) else {}
    out.append(f"# Load test: {meta.get('name', os.path.basename(run))}\n")
    if meta:
        out.append(' | '.join(f'{k}: {v}' for k, v in meta.items() if k != 'name') + '\n')

    stats = read_csv(os.path.join(run, 'stats_stats.csv'))
    if stats:
        out.append('## Requests\n')
        out.append('| Request | Count | Fail % | p50 ms | p95 ms | p99 ms | Max ms | Req/s |')
        out.append('|---|---|---|---|---|---|---|---|')
        rows = sorted(stats, key=lambda r: (r['Name'] == 'Aggregated', -num(r['95%'])))
        for r in rows:
            n = num(r['Request Count'])
            fails = num(r['Failure Count'])
            name = f"**{r['Name']}**" if r['Name'] == 'Aggregated' else r['Name']
            out.append(f"| {name} | {int(n)} | {100 * fails / n if n else 0:.1f} | {r['50%']} | {r['95%']} | {r['99%']} | "
                       f"{num(r['Max Response Time']):.0f} | {num(r['Requests/s']):.2f} |")
        out.append('')

    fails = read_csv(os.path.join(run, 'stats_failures.csv'))
    if fails:
        out.append('## Failures\n')
        out.append('| Request | Error | Count |')
        out.append('|---|---|---|')
        for r in sorted(fails, key=lambda r: -num(r['Occurrences']))[:15]:
            out.append(f"| {r['Name']} | {r['Error'][:100]} | {r['Occurrences']} |")
        out.append('')

    ds = read_csv(os.path.join(run, 'docker_stats.csv'))
    if ds:
        by = defaultdict(list)
        for r in ds:
            by[r['name']].append(r)
        out.append('## Server load (sampled every 5 s)\n')
        out.append('| Container | CPU avg % | CPU max % | Memory max MiB |')
        out.append('|---|---|---|---|')
        for name, rs in sorted(by.items()):
            cpu = [num(r['cpu']) for r in rs]
            mem = [num(r['mem_mib']) for r in rs]
            out.append(f'| {name} | {sum(cpu) / len(cpu):.0f} | {max(cpu):.0f} | {max(mem):.0f} |')
        out.append('\n(100% = one CPU core.)\n')

    ev = os.path.join(run, 'events.jsonl')
    if os.path.exists(ev):
        out.append('## Chaos attacks\n')
        out.append('| Attack | Details | API back after (s) |')
        out.append('|---|---|---|')
        for line in open(ev):
            e = json.loads(line)
            details = ', '.join(f'{k}={v}' for k, v in e.items() if k not in ('t', 'attack', 'recovery_s'))
            rec = e.get('recovery_s')
            out.append(f"| {e['attack']} | {details} | {'never (>180)' if rec is None and 'error' not in e else rec} |")
        out.append('')

    out.append('## Data check\n')
    text, _ = check_data(run)
    out.append(text + '\n')

    top = os.path.join(run, 'pg_top.txt')
    if os.path.exists(top):
        out.append('## Slowest SQL (total time)\n')
        out.append('```\n' + open(top).read().strip() + '\n```\n')

    with open(os.path.join(run, 'summary.md'), 'w') as f:
        f.write('\n'.join(out))
    print(os.path.join(run, 'summary.md'))


if __name__ == '__main__':
    main(sys.argv[1])
