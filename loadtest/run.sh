#!/usr/bin/env bash
# One load test run against the loadtest stack. Writes results/<name>/summary.md.
#
#   ./run.sh <name> [--users 25] [--admins 2] [--clients web] [--time 10m] [--pace 1] [--chaos] [--reset-data]
#
#   --users      annotators at the same time. Admins come on top of this.
#   --clients    desktop (default, annotators use the desktop app), web, or mix (half each).
#   --offline-download 0.5   share of desktop users who press "Download for offline" at start.
#   --pace 1     real annotator speed (from profile.json). 0 = no waiting at all (stress).
#   --chaos      run chaos_monkey.py next to the load.
#   --reset-data reseed the database first, so every run starts from the same data.
#
# Start the stack first: docker compose up -d (see README.md).
set -euo pipefail
cd "$(dirname "$0")"

NAME="${1:?Usage: ./run.sh <name> [--users N] [--time 10m] [--pace P] [--chaos] [--reset-data]}"; shift
USERS=25; TIME=10m; PACE=1; CHAOS=0; RESET=0; ADMINS=2; CLIENTS=desktop; OFFLINE=0
while [ $# -gt 0 ]; do
    case "$1" in
        --users) USERS="$2"; shift 2 ;;
        --offline-download) OFFLINE="$2"; shift 2 ;;
        --clients) CLIENTS="$2"; shift 2 ;;
        --time) TIME="$2"; shift 2 ;;
        --pace) PACE="$2"; shift 2 ;;
        --admins) ADMINS="$2"; shift 2 ;;
        --chaos) CHAOS=1; shift ;;
        --reset-data) RESET=1; shift ;;
        *) echo "Unknown option $1"; exit 1 ;;
    esac
done

OUT="results/$(date +%Y%m%d-%H%M%S)-$NAME"
mkdir -p "$OUT"
source .venv/bin/activate
DC="docker compose"
PSQL="$DC exec -T db psql -U postgres -d drishti_loadtest -At"

if [ "$RESET" = 1 ]; then
    echo ">> Reseeding data"
    $DC exec -T backend python manage.py seed_loadtest --reset --annotators "$USERS" --batches 1 --images 18000 | tail -2
fi

secs() { case "$1" in *m) echo $(( ${1%m} * 60 ));; *h) echo $(( ${1%h} * 3600 ));; *s) echo "${1%s}";; *) echo "$1";; esac; }
DUR=$(secs "$TIME")
case "$CLIENTS" in
    web) CLASSES="WebAnnotator" ;;
    desktop) CLASSES="DesktopAnnotator" ;;
    mix) CLASSES="WebAnnotator DesktopAnnotator" ;;
    *) echo "--clients must be web, desktop or mix"; exit 1 ;;
esac
[ "$ADMINS" -gt 0 ] && CLASSES="$CLASSES Admin"
cat > "$OUT/meta.json" <<EOF
{"name": "$NAME", "annotators": $USERS, "clients": "$CLIENTS", "admins": $ADMINS, "time": "$TIME", "pace": $PACE, "chaos": $CHAOS, "offline_download": $OFFLINE,
 "gunicorn": "$($DC exec -T backend sh -c 'cat /proc/1/cmdline | tr "\0" " "' | sed 's/"//g')", "started": "$(date -Is)"}
EOF

echo ">> Resetting SQL stats"
$PSQL -c "select pg_stat_statements_reset()" >/dev/null

echo ">> Sampling container CPU and memory"
echo "time,name,cpu,mem_mib" > "$OUT/docker_stats.csv"
(
    while true; do
        docker stats --no-stream --format '{{.Name}},{{.CPUPerc}},{{.MemUsage}}' \
            $($DC ps -q) 2>/dev/null | while IFS=, read -r n c m; do
            mem=$(echo "$m" | awk '{v=$1; if (v ~ /GiB/) {sub("GiB","",v); v*=1024} else {sub("MiB","",v)}; print v}')
            echo "$(date +%s),$n,${c%\%},$mem"
        done >> "$OUT/docker_stats.csv"
        sleep 5
    done
) &
SAMPLER=$!

MONKEY=""
if [ "$CHAOS" = 1 ]; then
    echo ">> Chaos monkey on"
    python chaos_monkey.py --duration "$DUR" --out "$OUT/events.jsonl" > "$OUT/chaos.log" 2>&1 &
    MONKEY=$!
fi
trap 'kill $SAMPLER 2>/dev/null; [ -n "$MONKEY" ] && kill $MONKEY 2>/dev/null; python -c "import chaos_monkey as c; c.clear_faults()"' EXIT

echo ">> $USERS $CLIENTS annotators + $ADMINS admins, $TIME, pace $PACE"
# Admins have a fixed count, so locust gets annotators + admins as the total.
LT_PACE="$PACE" LT_ANNOTATORS="$USERS" LT_ADMINS="$ADMINS" LT_RESULTS="$OUT" LT_OFFLINE_DOWNLOAD="$OFFLINE" \
    locust -f locustfile.py $CLASSES --headless -u "$((USERS + ADMINS))" -r 5 -t "$TIME" -H http://127.0.0.1:8100 \
    --csv "$OUT/stats" --csv-full-history --html "$OUT/report.html" --only-summary > "$OUT/locust.log" 2>&1 || true
[ -n "$MONKEY" ] && wait $MONKEY 2>/dev/null || true

echo ">> Top SQL"
$PSQL -F ' | ' -c "
select round(total_exec_time)::int as total_ms, calls, round(mean_exec_time::numeric,1) as mean_ms,
       round(max_exec_time::numeric,1) as max_ms, left(regexp_replace(query, '\s+', ' ', 'g'), 160)
from pg_stat_statements where dbid = (select oid from pg_database where datname='drishti_loadtest')
order by total_exec_time desc limit 15" > "$OUT/pg_top.txt"

python report.py "$OUT"
