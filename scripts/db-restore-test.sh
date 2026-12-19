#!/usr/bin/env bash
# Checks that a database backup can really be restored. Nothing of the live system is touched:
# the dump goes into a throwaway Postgres container that is removed at the end.
#
#   scripts/db-restore-test.sh                 the newest dump in /home/mlvm/drishti-backups
#   scripts/db-restore-test.sh <file.dump>     a given dump
#
# It prints how many rows a few main tables have, so they can be compared with the live database.
set -eu

BACKUPS=${BACKUPS:-/home/mlvm/drishti-backups}
FILE=${1:-$(ls -1 "$BACKUPS"/hourly/drishti-*.dump | sort | tail -1)}
NAME=drishti-restore-test-$$

echo "Restoring $FILE into a throwaway database..."
docker run -d --rm --name "$NAME" -e POSTGRES_HOST_AUTH_METHOD=trust \
    -v "$(cd "$(dirname "$FILE")" && pwd)/$(basename "$FILE"):/restore.dump:ro" postgres:14 > /dev/null
trap 'docker rm -f "$NAME" > /dev/null 2>&1' EXIT

until docker exec "$NAME" pg_isready -q -U postgres; do sleep 1; done
sleep 2
start=$(date +%s)
docker exec "$NAME" pg_restore -U postgres -d postgres --no-owner --exit-on-error /restore.dump
echo "Restored in $(( $(date +%s) - start )) s."

for table in users projects batches images annotations training_runs; do
    printf '%-16s %s\n' "$table" "$(docker exec "$NAME" psql -U postgres -tAc "select count(*) from $table" 2>/dev/null || echo '(missing)')"
done
