#!/bin/sh
set -eu
umask 077
case "$BACKUP_DESTINATION" in
    :*) echo "Use a named rclone remote for backups." >&2; exit 1 ;;
    *:*) ;;
    *) echo "Use a named rclone remote for backups." >&2; exit 1 ;;
esac
case "$BACKUP_INTERVAL_SECONDS" in
    ''|*[!0-9]*) exit 1 ;;
esac
[ "$BACKUP_INTERVAL_SECONDS" -gt 0 ] || exit 1

PGPASSWORD=$(cat /run/secrets/db_password)
export PGPASSWORD
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

while :; do
    stamp=$(date -u +%Y%m%dT%H%M%SZ)
    name="spine-$stamp-$(hostname).dump"
    pg_dump -h db -U rotation -Fc --no-owner --no-acl -f "$work/$name"
    pg_restore --list "$work/$name" >/dev/null
    rclone copyto "$work/$name" "${BACKUP_DESTINATION%/}/$name"
    rm "$work/$name"
    echo "Backup uploaded: $name"
    [ "${1:-}" = "--once" ] && exit 0
    sleep "$BACKUP_INTERVAL_SECONDS"
done
