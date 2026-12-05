# Local production-like environment

This standalone Compose project is a benchmark/smoke-test environment, not a
public deployment. It does not modify the existing compose.yaml, uses a separate
PostgreSQL volume, and publishes only Nginx on 127.0.0.1:8080. Both catalogue
flags are set at build time. Node runs only in the build stage.

From the repository root in PowerShell, generate a dedicated environment file
once. Keep it private and retain it after the database is initialized.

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

## Build and update

Run this block from the repository root in PowerShell. Generate a fresh tag for
each build, including builds from a working tree with uncommitted changes. Compose
builds the PHP image through `app` once for both services, and builds Nginx
separately with the same tag. The database keeps its existing volume.

```powershell
$env:ROTATION_PROD_BUILD_TAG = "local-$(git rev-parse --short HEAD)-$([DateTime]::UtcNow.ToString('yyyyMMdd-HHmmssfff'))"

function Invoke-SpineCompose {
    docker compose --env-file .env.production-local -f compose.production-local.yaml @args
    if ($LASTEXITCODE -ne 0) { throw "Compose failed ($LASTEXITCODE)." }
}

& {
    Invoke-SpineCompose config --quiet
    Invoke-SpineCompose build app web
    Invoke-SpineCompose up -d --wait db
    Invoke-SpineCompose stop worker web app
    Invoke-SpineCompose run --rm --no-deps app php artisan migrate --force
    Invoke-SpineCompose up -d --no-build --force-recreate --no-deps --wait app worker web
    Invoke-SpineCompose ps
}
```

The app, worker and web services pause during migration. A failed migration
stops the update before recreation. Investigate the error before restarting
services. Nginx is recreated with the new frontend and PHP-FPM address.

## Verify the running PHP image

In the same PowerShell session, compare the actual image IDs with the image
built for this update.

```powershell
$app = Invoke-SpineCompose ps -q app
$worker = Invoke-SpineCompose ps -q worker
if (-not $app -or -not $worker) { throw "App or worker is missing." }

$appImage = docker inspect --format '{{.Image}}' $app
if ($LASTEXITCODE -ne 0) { throw "Could not inspect app." }
$workerImage = docker inspect --format '{{.Image}}' $worker
if ($LASTEXITCODE -ne 0) { throw "Could not inspect worker." }
$expected = docker image inspect --format '{{.Id}}' "rotation-production-local-app:${env:ROTATION_PROD_BUILD_TAG}"
if ($LASTEXITCODE -ne 0) { throw "Could not inspect the built image." }
if ($appImage -ne $expected -or $workerImage -ne $expected) {
    throw "Image mismatch. App $appImage, worker $workerImage, expected $expected."
}
"App and worker image ID $expected"
curl.exe --fail --silent --show-error http://127.0.0.1:8080/up
```

Stop browsing the development instance while warming the new catalogue; the two
instances have separate rate-limit state. Visit http://127.0.0.1:8080 and inspect
Network for `/api/v1/catalogue` requests. First requests to the fresh database
may contact MusicBrainz. Test `/up` and `/api/v1/catalogue/albums/{mbid}?metadata=1`
again after successful import to measure warm reads.

To stop the isolated environment while keeping its database, use the same
PowerShell session or restore `ROTATION_PROD_BUILD_TAG` to the tag used for the
running stack:

```powershell
docker compose --env-file .env.production-local -f compose.production-local.yaml down
```

Changes to code require rebuilding the corresponding image; OPcache timestamps
are disabled for the immutable PHP image. The environment intentionally does not
configure TLS, public ingress or backups. The legacy
Node proxy remains available to the existing academic deployment.
