# Local production-like environment

This standalone Compose project is a benchmark/smoke-test environment, not a
public deployment. It does not modify the existing compose.yaml, uses a separate
PostgreSQL volume, and publishes only Nginx on 127.0.0.1:8080. Both catalogue
flags are set at build time. Node runs only in the build stage.

From the repository root in PowerShell, generate a dedicated environment file
once. Keep it private; do not overwrite it after the database is initialized.

```powershell
if (-not (Test-Path .env.production-local)) {
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $key = New-Object byte[] 32
    $password = New-Object byte[] 32
    $rng.GetBytes($key)
    $rng.GetBytes($password)
    $rng.Dispose()
    @(
        "ROTATION_PROD_APP_KEY=base64:$([Convert]::ToBase64String($key))"
        "ROTATION_PROD_DB_PASSWORD=$([Convert]::ToBase64String($password))"
        "MUSICBRAINZ_CONTACT=https://github.com/entroncamento"
    ) | Set-Content -Encoding ascii .env.production-local
}
```

```powershell
docker compose --env-file .env.production-local -f compose.production-local.yaml build
docker compose --env-file .env.production-local -f compose.production-local.yaml up -d db
docker compose --env-file .env.production-local -f compose.production-local.yaml run --rm app php artisan migrate --force
docker compose --env-file .env.production-local -f compose.production-local.yaml up -d
docker compose --env-file .env.production-local -f compose.production-local.yaml ps
```

Stop browsing the development instance while warming the new catalogue; the two
instances have separate rate-limit state. Visit http://127.0.0.1:8080 and inspect
Network for `/api/v1/catalogue` requests. First requests to the fresh database
may contact MusicBrainz. Test `/up` and `/api/v1/catalogue/albums/{mbid}?metadata=1`
again after successful import to measure warm reads.

To stop the isolated environment while keeping its database:

```powershell
docker compose --env-file .env.production-local -f compose.production-local.yaml down
```

Do not use `down -v` unless you intend to delete this environment's database.
Changes to code require rebuilding the corresponding image; OPcache timestamps
are disabled for the immutable PHP image. The environment intentionally does not
configure TLS, public ingress, backups, queues, or public deployment. The legacy
Node proxy remains available to the existing academic deployment.
