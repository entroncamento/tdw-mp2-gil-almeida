#!/bin/sh
set -eu

if [ -z "${APP_KEY:-}" ]; then
    : "${SPINE_APP_KEY:?Link the generated Render key or supply APP_KEY}"
    export APP_KEY="base64:$SPINE_APP_KEY"
fi

case "${1:-web}" in
    migrate)
        exec php artisan migrate --force
        ;;
    worker)
        exec php artisan queue:work database --queue=catalogue --sleep=3 --timeout=60 --tries=10
        ;;
    web)
        export APP_URL="${APP_URL:-${RENDER_EXTERNAL_URL:-}}"
        : "${APP_URL:?Set APP_URL or use the Render web service URL}"
        port="${PORT:-10000}"
        case "$port" in ''|*[!0-9]*) exit 2 ;; esac
        sed -i "s/^    listen [0-9]*;/    listen $port;/" /etc/nginx/conf.d/spine.conf
        rm -f /etc/supervisor/conf.d/spine-worker.conf
        if [ "${SPINE_EMBEDDED_WORKER:-false}" = true ]; then
            php artisan migrate --force
            cat > /etc/supervisor/conf.d/spine-worker.conf <<'EOF'
[program:worker]
command=php artisan queue:work database --queue=catalogue --sleep=3 --timeout=60 --tries=10
user=www-data
autorestart=true
stopwaitsecs=65
stdout_logfile=/dev/stdout
stdout_logfile_maxbytes=0
redirect_stderr=true
EOF
        fi
        exec supervisord -n -c /etc/spine-supervisord.conf
        ;;
    *) exit 2 ;;
esac
