#!/usr/bin/env bash
# Periodic backups of the Drishti database. Runs inside the "db-backup" container
# (see docker-compose.prod.yml), which has pg_dump and reaches the database as "db".
#
# Once an hour it makes one compressed dump (pg_dump custom format) and checks that it can
# be read back. The same file is kept in up to three folders, as hard links, so it takes
# the disk space only once:
#
#   /backups/hourly/   every dump, the last KEEP_HOURLY (default 48, two days)
#   /backups/daily/    the first dump of each day, the last KEEP_DAILY (default 14)
#   /backups/weekly/   the first dump of each week (Monday), the last KEEP_WEEKLY (default 8)
#
# /backups/status.json says when the last dump worked, and the last error.
# When the disk has less than MIN_FREE_GB free, no dump is made and the error says so.
#
# Restore: see docs/deployment.md, "Backups". scripts/db-restore-test.sh checks the newest
# dump by restoring it into a throwaway database.
set -u

DIR=${BACKUP_DIR:-/backups}
DB=${PGDATABASE:-postgres}
KEEP_HOURLY=${KEEP_HOURLY:-48}
KEEP_DAILY=${KEEP_DAILY:-14}
KEEP_WEEKLY=${KEEP_WEEKLY:-8}
MIN_FREE_GB=${MIN_FREE_GB:-20}
EVERY=${BACKUP_EVERY_SECONDS:-3600}

mkdir -p "$DIR/hourly" "$DIR/daily" "$DIR/weekly"

log() { echo "$(date -u +%FT%TZ) $*"; }

status() {
    # $1 ok|error, $2 message, $3 file, $4 bytes
    local now; now=$(date -u +%FT%TZ)
    local last_ok=""
    [ -f "$DIR/status.json" ] && last_ok=$(sed -n 's/.*"last_ok": "\([^"]*\)".*/\1/p' "$DIR/status.json")
    [ "$1" = ok ] && last_ok=$now
    printf '{"last_run": "%s", "result": "%s", "last_ok": "%s", "message": "%s", "file": "%s", "bytes": %s}\n' \
        "$now" "$1" "$last_ok" "$2" "$3" "${4:-0}" > "$DIR/status.json.tmp"
    mv "$DIR/status.json.tmp" "$DIR/status.json"
}

# Keep the newest $2 dumps in folder $1, remove the rest.
prune() {
    ls -1 "$1"/drishti-*.dump 2>/dev/null | sort -r | tail -n +$(($2 + 1)) | while read -r old; do
        rm -f "$old"
    done
}

backup_once() {
    local free_gb
    free_gb=$(df -P -B1G "$DIR" | awk 'NR==2 {print $4}')
    if [ "${free_gb:-0}" -lt "$MIN_FREE_GB" ]; then
        log "Skipped: only ${free_gb} GB free on the backup disk, the limit is ${MIN_FREE_GB} GB."
        status error "Skipped: only ${free_gb} GB free on the backup disk." "" 0
        return 1
    fi

    local stamp name tmp
    stamp=$(date -u +%Y-%m-%dT%H%M%SZ)
    name="drishti-$stamp.dump"
    tmp="$DIR/hourly/.$name.part"

    if ! pg_dump -Fc -Z 6 -d "$DB" -f "$tmp" 2> "$DIR/last-error.log"; then
        log "pg_dump failed: $(tail -1 "$DIR/last-error.log")"
        status error "pg_dump failed: $(tail -1 "$DIR/last-error.log" | tr -d '"')" "" 0
        rm -f "$tmp"
        return 1
    fi
    # A dump that pg_restore can not list is no backup.
    if ! pg_restore --list "$tmp" > /dev/null 2> "$DIR/last-error.log"; then
        log "The dump can not be read back: $(tail -1 "$DIR/last-error.log")"
        status error "The dump can not be read back." "" 0
        rm -f "$tmp"
        return 1
    fi
    mv "$tmp" "$DIR/hourly/$name"

    local day week
    day=$(date -u +%Y-%m-%d)
    week=$(date -u +%G-W%V)
    # The first dump of a day or week is also kept there. Hard links: no extra space.
    ls "$DIR/daily"/drishti-"$day"T*.dump > /dev/null 2>&1 || ln "$DIR/hourly/$name" "$DIR/daily/$name"
    [ -f "$DIR/weekly/$week" ] || { ln "$DIR/hourly/$name" "$DIR/weekly/$name" && touch "$DIR/weekly/$week"; }

    prune "$DIR/hourly" "$KEEP_HOURLY"
    prune "$DIR/daily" "$KEEP_DAILY"
    prune "$DIR/weekly" "$KEEP_WEEKLY"
    # Week markers of weeks that are no longer kept.
    ls -1 "$DIR/weekly"/*-W* 2>/dev/null | sort -r | tail -n +$((KEEP_WEEKLY + 1)) | xargs -r rm -f

    local bytes
    bytes=$(stat -c %s "$DIR/hourly/$name")
    log "Saved $name ($((bytes / 1048576)) MB)."
    status ok "Saved." "$name" "$bytes"
}

log "Database backups every ${EVERY} s into $DIR. Keeping ${KEEP_HOURLY} hourly, ${KEEP_DAILY} daily, ${KEEP_WEEKLY} weekly."
# Wait for the database after a restart of the whole stack.
until pg_isready -q -d "$DB"; do sleep 5; done
while true; do
    backup_once
    sleep "$EVERY"
done
