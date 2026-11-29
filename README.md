# Rotation

Music discovery and personal record archive. The current academic release provides live album search, album detail pages, editions and tracklists using MusicBrainz and Cover Art Archive. The personal library remains an explicitly labelled demonstration until the persistent backend is implemented.

## Requirements

- Node.js 24 LTS (native TypeScript stripping is used by the production server)
- pnpm 10.34.3
- A valid, reachable application contact for MusicBrainz (ROTATION_CONTACT)

## Development (PowerShell)

```powershell
pnpm install --frozen-lockfile
$env:ROTATION_CONTACT = "your-contact@example.com"
pnpm dev
```

Open http://localhost:8443. The contact is server-side; never put secrets in VITE_* variables.

## Checks and production

```powershell
pnpm check
$env:ROTATION_CONTACT = "your-contact@example.com"
pnpm start
```

The production server serves `dist/` and the MusicBrainz API proxy on the same origin. It uses `PORT` (8443 by default). `/healthz` reports process liveness, not upstream availability. The browser router receives the SPA HTML for direct navigation; missing assets and API routes return errors instead.

The MusicBrainz proxy accepts only the endpoints and parameters needed by Rotation. A single process spaces upstream request starts at least 1100 ms apart, caps the pending queue at 20 and caches up to 100 successful responses for five minutes. Cache and rate limits are process-local: use a single instance for this release. Shared limits and cache storage are required before scaling horizontally. See the [MusicBrainz API policy](https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting).

## Deployment (Render Web Service)

- Runtime: Node.js 24
- Build: `pnpm install --frozen-lockfile --prod=false && pnpm check`
- Start: `pnpm start`
- Health check: `/healthz`
- Environment: `ROTATION_CONTACT` with a real contact; platform-provided `PORT`
- Single instance; do not set `VITE_MUSICBRAINZ_BASE_URL` when using the same-origin proxy.

The production server and integration tests need no new npm dependencies. CI runs typecheck, unit tests, server integration tests and a build on pushes to main and pull requests.

The free hosting tier may sleep and is intended for a small demonstration, not high-volume traffic.
