FROM rclone/rclone:latest AS rclone
FROM postgres:18
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
COPY backup.sh /opt/spine/backup.sh
ENTRYPOINT ["/bin/sh", "/opt/spine/backup.sh"]
