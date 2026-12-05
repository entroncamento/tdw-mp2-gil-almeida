#!/bin/sh
set -eu
APP_KEY=$(cat /run/secrets/app_key)
DB_PASSWORD=$(cat /run/secrets/db_password)
test -n "$APP_KEY" && test -n "$DB_PASSWORD" || exit 1
export APP_KEY DB_PASSWORD
exec docker-php-entrypoint "$@"
