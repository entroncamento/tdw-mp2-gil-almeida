# SPINE on a VPS

Use a Linux VPS with Docker Engine and Compose v2. Point a staging DNS name at the VPS. Publish TCP 80 and 443 to Caddy and restrict SSH to administrators. Publish an AAAA record only if IPv6 works end to end. Caddy provisions certificates and redirects HTTP to HTTPS. The IP in `SPINE_PROXY_IP` is the only proxy Laravel trusts in this configuration. If the defaults conflict with another network, set a free `SPINE_INGRESS_SUBNET`, a dynamic `SPINE_INGRESS_POOL` inside it, and a proxy IP outside the pool but inside the subnet.

## Prepare staging

Run from the root of the release checkout. The paths in `.env.public` must resolve on the VPS and point to files provided by the hosting secret store or provisioned by an administrator. Keep these files outside the checkout. The DB password remains the same across updates. Retain the Laravel key separately in encrypted storage for recovery.

```bash
sudo install -d -m 0700 /etc/spine
cp docker/public/.env.example .env.public
chmod 600 .env.public
${EDITOR:-vi} .env.public
```

Set `SPINE_DOMAIN` to the bare staging hostname, `ACME_EMAIL` to the operator contact and `MUSICBRAINZ_CONTACT` to a real contact for this deployment. Set `SPINE_RELEASE` to a unique tag for the checkout. Point `APP_KEY_FILE` and `DB_PASSWORD_FILE` at single-line plain-text files containing the Laravel key and database password respectively. Use Unix line endings if the file ends with a newline. A new Laravel key must contain `base64:` followed by 32 random bytes encoded in Base64. Set `BACKUP_CONFIG_FILE` to a protected rclone config and `BACKUP_DESTINATION` to an external named remote and prefix, for example `spine-encrypted:staging`. Use a separate destination for each environment. Use encryption for real data and configure retention and object versioning at the remote.

For an invite beta, put a separate account per invitee in the Caddy access file pointed to by `BETA_ACCESS_FILE`. Generate each hash interactively so the password stays out of shell history. Keep the access file in a protected directory and readable by Caddy inside the edge container.

```bash
docker run --rm -it caddy:2-alpine caddy hash-password
sudoedit /etc/spine/access.caddy
```

```caddyfile
basic_auth {
    invitee-name <paste-hash-here>
}
```

Caddy gates the entire site, including the registration page and public lists. Invitees then create their own SPINE accounts behind the gate. The Basic Auth credential is separate from the SPINE session. Remove an invitee's entry and run `spine up -d --force-recreate edge` to revoke access.

## First staging start

```bash
spine() { docker compose --env-file .env.public -f compose.production-public.yaml "$@"; }
spine config --quiet
spine build app web backup
spine up -d --wait db
spine run --rm --no-deps app php artisan migrate --force
spine up -d --no-build --wait app web worker edge backup
spine ps
test "$(docker inspect --format '{{.Image}}' "$(spine ps -q app)")" = \
     "$(docker inspect --format '{{.Image}}' "$(spine ps -q worker)")"
spine exec -T worker /bin/sh /opt/spine/with-secrets.sh php artisan queue:failed
spine logs --tail=50 worker backup edge
```

Only the edge publishes ports. The web service reaches PHP-FPM over the internal backend network. PostgreSQL has no outbound network. App and worker have outbound access for catalogue providers, and backup has outbound access to the configured remote. The worker health check observes the queue process. A successful test upload and an empty failure list verify that it can also consume work.

## Backup and restore

The backup service runs once at start and every 24 hours by default. It checks the archive table of contents before uploading. Alert on backup errors and on the absence of a fresh object at the remote. Keep the credentials for restores separate from write-only backup credentials if your storage policy requires it.

```bash
# On-demand pre-update backup. Record the resulting object name.
spine run --rm --no-deps backup --once

# Restore drill into an unused database in staging. Specify a verified object.
read -r -p 'Backup object name: ' backup_name
spine exec -T db createdb -U rotation rotation_restore_check
spine run --rm --no-deps --entrypoint rclone backup cat "spine-encrypted:staging/$backup_name" |
  spine exec -T db pg_restore -U rotation -d rotation_restore_check --exit-on-error --no-owner --no-acl
spine run --rm --no-deps -e DB_DATABASE=rotation_restore_check app php artisan migrate:status
```

Run the restore commands under Bash with `set -o pipefail`. Replace the remote and prefix with the configured destination. Use a fresh database name for each drill. For a live recovery, stop the edge and worker, then restore and verify a fresh database using the same procedure. Retain the old database. Set `SPINE_DB_DATABASE` to the verified database name in `.env.public`, then recreate the app, web, worker and backup so they use the restored database. Verify the restored data and account sessions before reopening the edge.

## Update and rollback

Record the current release tag and retain its images. Take and verify an on-demand backup. Set `SPINE_RELEASE` to a new tag and build before stopping services. During migration, stop the edge to stop incoming writes. Keep it stopped if migration or verification fails.

```bash
spine build app web backup
spine stop edge worker web app
spine run --rm --no-deps backup --once
spine run --rm --no-deps app php artisan migrate --force
spine up -d --no-build --force-recreate --no-deps --wait app web worker
spine up -d --no-build edge backup
spine exec -T worker /bin/sh /opt/spine/with-secrets.sh php artisan queue:failed
```

For a compatible schema, stop the edge and worker, put the previous tag back in `.env.public`, and run the two `up` commands above without building. If the schema is incompatible, keep the edge closed. Restore the pre-update backup into a fresh database, validate it with the previous image, and set `SPINE_DB_DATABASE` as described above before restarting. Reconcile writes accepted since the backup separately. Preserve the PostgreSQL and Caddy volumes.

## Acceptance on the domain

- Verify DNS, automatic certificate issuance, the HTTP redirect and secure cookies in a real browser. Test registration, sign-in, CSRF, account isolation and logout through the edge.
- Attempt a spoofed forwarded header from an external client and verify the application still sees the correct scheme and client IP. Keep the edge as the only exposed entry point.
- Upload a synthetic 44 MB CSV, close the browser after the upload is accepted and verify the worker completes it. Caddy and Nginx allow a 65 MiB request, and PHP allows a 64 MiB uploaded file. Check any upstream firewall or additional proxy limits and available temporary disk space.
- Verify the backup reaches off-host storage, restore it, check image parity and exercise failure alerts before opening the beta.

Keep the access file protected for staging and invitation-only access. Before allowing public registration, approve the account recovery, email verification, deletion, moderation, retention and incident-response workflows, and verify abuse limits on the public IP path. Replace the access file with an explicitly reviewed empty one only after those checks pass.
