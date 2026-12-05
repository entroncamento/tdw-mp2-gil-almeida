# SPINE — local beta readiness

This is a release checklist, not a certification of security, accessibility or public deployment readiness.

## Automated gates

- [ ] `pnpm check` (types, Vitest, Node server tests and production build).
- [ ] `docker compose exec app ./vendor/bin/pint --test`.
- [ ] `docker compose exec app php artisan test` (isolated test database).
- [ ] `prod build web` (now rejects TypeScript errors before bundling).
- [ ] `prod up -d --no-deps web` after a successful build.
- [ ] `node scripts/spine-http-smoke.mjs` (read-only local production checks, no accounts or upstream requests).
- [ ] `prod ps`, `prod top worker`, `prod exec app php artisan queue:failed`.

## Browser and device acceptance

- [ ] At 320, 390, 768 and 1440 CSS pixels: no unintended horizontal page overflow; shelf scrolling is contained.
- [ ] Keyboard-only: navigate search, album detail, shelf, recommendations and dialogs; visible focus, Escape and focus restoration.
- [ ] With reduced motion enabled: no forced shared-element motion; all actions remain usable.
- [ ] On a touch device: static cover initially; activate 3D, scroll outside it, use rotation controls, exit and reopen. Check that the scene chunk is not fetched before opt-in on a fresh page.
- [ ] Verify image failure and unavailable WebGL: meaningful fallback and usable album actions.
- [ ] Discovery: local results survive upstream failure; verify independent pagination, empty results and no duplicate visible MBIDs.
- [ ] Library: preserve copy selection and order after reload and back navigation, including multiple editions of one album.
- [ ] Two disposable accounts: friend request, recommendation, save, log attributed listen, repeat listen, dismiss, sign out and verify session isolation.
- [ ] Measure Lighthouse and actual network transfer on mobile and desktop. The gzip build report is not a measured loading time or accessibility score.

## Before opening to the public

- [ ] Separate production environment; HTTPS, secure session cookies, correct trusted proxy configuration, debug disabled and protected secrets.
- [ ] Password recovery, email verification, account deletion, abuse reporting/moderation and privacy/data retention policy.
- [ ] Tested database backup and restore, deployment and rollback runbook, operational monitoring and queue failure alerts.
- [ ] Review MusicBrainz and Cover Art Archive terms and attribution, third-party model license and image availability.
- [ ] Review dependencies, security headers and application security against the actual public configuration.

The existing Compose file is a loopback-only local production simulation. Do not expose it directly on the internet. Run database migrations before enabling workers. No public deployment is performed by this checklist.
