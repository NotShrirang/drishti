"""Measure how fast real annotators work and write profile.json for the load test.

Read only. Run it against the production database for the best numbers:

    python calibrate.py "host=127.0.0.1 port=5432 user=postgres dbname=<db>" > profile.json

It uses the gaps between one annotator's annotated_at times (1 s to 10 min, so breaks and
nights are left out) and prints the request mix that Silk recorded, for comparison.
"""

import json
import sys

import psycopg2

Q = [0.1, 0.25, 0.5, 0.75, 0.9]


def main(dsn):
    with psycopg2.connect(dsn) as c, c.cursor() as cur:
        cur.execute('SET TRANSACTION READ ONLY')
        cur.execute("""
            with t as (
              select extract(epoch from annotated_at - lag(annotated_at)
                     over (partition by annotated_by_id order by annotated_at)) d
              from images where annotated_at is not null)
            select percentile_cont(%s::float8[]) within group (order by d), count(*)
            from t where d between 1 and 600""", (Q,))
        vals, n = cur.fetchone()
        if not n:
            raise SystemExit('No annotation history found.')
        mix = []
        try:
            cur.execute("""
                select method || ' ' || regexp_replace(path, '/[0-9]+', '/N', 'g'), count(*),
                       round(avg(time_taken)::numeric)
                from silk_request group by 1 order by 2 desc limit 15""")
            mix = cur.fetchall()
        except psycopg2.Error:
            c.rollback()
    print(json.dumps({
        '_note': f'Measured from {n} gaps between annotations.',
        'seconds_per_image': {'q': Q, 'v': [round(v, 1) for v in vals], 'max': 300},
    }, indent=2))
    if mix:
        print('\nRequest mix seen by Silk (not part of the profile):', file=sys.stderr)
        for path, count, ms in mix:
            print(f'  {count:6d}  {ms:>6} ms  {path}', file=sys.stderr)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'host=127.0.0.1 port=5432 user=postgres dbname=postgres')
