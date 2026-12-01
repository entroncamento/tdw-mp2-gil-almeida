# Catalogue ingestion

Operator-only CLI, database queue `catalogue`. Browse artist release groups (album and EP types, including secondary types) using the existing MusicBrainz transport. Each page contains at most ten groups. Existing albums are skipped; physical releases, tracks and genres are not imported by this workflow. The normal catalogue detail flow remains responsible for enrichment.

The `catalogue_ingestions` table stores a unique artist MBID, generation, cursor, total (as last reported), counts and status. Cursor advancement, new album persistence and the next database job share one transaction. Re-delivery is safe: a generation and cursor check under row lock rejects obsolete jobs. `--resume` creates a new generation at the saved cursor; `--restart` scans again from zero without deleting albums. MusicBrainz browse pages are not a snapshot, so changes during a scan can alter pagination. A subsequent restart can discover missed groups.

The database queue and catalogue must share the same default database connection with `after_commit=false`. Use one worker initially, `retry_after=90`, worker timeout 60 seconds. Production PHP includes pcntl for queue worker timeouts. Never use a sync worker for ingestion. Temporary upstream errors defer a job at least 15 seconds and respect the transport's Retry-After hint. Ten attempts per page, then status failed. The next page is delayed three seconds. Interactive HTTP calls share the existing transport lock; this is cooperative pacing, not a guarantee of foreground priority.

Production local (PowerShell helper `prod` already defined):

```powershell
prod stop worker
prod build app
prod up -d app web
prod exec app php artisan migrate --force
prod up -d worker
prod exec db psql -U rotation -d rotation -c "SELECT name, musicbrainz_id FROM artists ORDER BY name;"
prod exec app php artisan rotation:ingest-artist <artist-mbid>
```

Before enabling the dedicated worker for the first time, stop any manual `queue:work` process with Ctrl+C in its terminal. Use only one catalogue worker. The worker shares the backend image, database, cache and MusicBrainz configuration with `app`. It restarts unless explicitly stopped, recycles every hour, and has a 75-second shutdown grace period (job timeout 60 seconds, database reservation expiry 90 seconds). A fresh database must be migrated before starting the worker. Deploy in the order above; after rebuilding the backend, bring up the worker again so it uses the new image. On normal restarts after migrations, `prod up -d` is sufficient.

Monitor without running a second worker:

```powershell
prod ps worker
prod logs -f --tail=50 worker
```

Ctrl+C exits log following without stopping the worker. To pause ingestion use `prod stop worker`; pending jobs remain in PostgreSQL. Resume with `prod up -d worker`. To inspect runs and failed jobs:

```powershell
prod exec app php artisan rotation:ingestion-status
prod exec app php artisan queue:failed
```

If a run failed, inspect logs and use `rotation:ingest-artist <artist-mbid> --resume`; avoid blindly replaying old jobs. Restarting a completed run with `--restart` is additive, not a full synchronization or deletion mechanism. No public ingestion route is exposed.
