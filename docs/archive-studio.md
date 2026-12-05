# Archive Studio

This expansion adds six authenticated views at `/archive?view=passport|sessions|maps|challenges|import|yearbook`. The original Archive tabs and the academic demo remain available.

## Record passport

Open a specific copy from Collection Intelligence or Passport. Acquisition details, notes and condition are shared with the existing collection record. Price is stored as integer minor units with an explicit EUR/USD/GBP currency. The last 50 edits made through Passport are shown; changes made via older collection controls are not audited, and this is not a tamper-proof audit log. Removing a physical copy also removes its passport history. No purchase information is shared with friends.

## Sessions and challenges

Plan up to 30 distinct indexed albums in order. Completion is an explicit action and creates one listening event per album in the same DB transaction as setting completed_at. The locked session row prevents duplicate events from repeated completion requests. Planned sessions can be deleted; completed sessions are retained. Individual listening events can still be removed through the existing library. Sessions use the completion time, not track duration or inferred listening times.

Challenges use an inclusive UTC date interval. Albums/artists/decades count distinct indexed entities from native listening events; scrobbles count imported track events separately. Metadata corrections and removal of underlying history can change progress. No public leaderboard or challenge sharing. Session notes and plans stay private; album events created on completion follow the existing opt-in listening-feed settings.

## Music maps

Interactive faceted graph-like catalogue navigation (artist/genre/decade intersections). Counts represent unique indexed records. Related artists share known genre tags, not an externally validated similarity score. Only a bounded set of top nodes and 24 records is shown at a time; missing metadata and incomplete catalogue coverage affect the results.

## Last.fm history

Import only data you have the right to use. As announced on 26 November 2026, from 1 December 2026 Last.fm Pro is required on the API-key owner account for reading history (`user.getRecentTracks`) and for new API keys. The free scrobbling write endpoints do not include history reads. See https://support.last.fm/t/api-update-pro-will-not-be-required-to-use-scrobbling-methods/121188 and https://www.last.fm/api/tos. The API terms and any research/commercial licence requirements still apply.

SPINE can import an existing authorized personal export without using the Last.fm API. Obtain your data from Last.fm using an authorized method; the privacy policy describes data access rights (https://www.last.fm/legal/privacy). No official export file schema is assumed. The browser accepts the following normalized formats:

```json
[{"artist":"Radiohead","track":"Nude","album":"In Rainbows","uts":1735732800}]
```

NDJSON: one object per line. CSV: headers `artist,track,album,uts`; album optional, `timestamp`, `date` or `played_at` may replace `uts`. Dates must be Unix seconds or ISO 8601 with an explicit timezone and seconds. Unknown or invalid timestamps are rejected, not invented. JSON/NDJSON requires numeric `uts`. Convert other export schemas before uploading. Maximum 200,000 rows and 64 MB per file, requests of 200 at a time. The whole file is validated locally first. Each server batch is atomic; a long import can be paused by leaving the page, and the same file can be re-uploaded safely to skip exact normalized duplicates. No scheduled synchronization. Imported tracks do not become full-album listens and do not enter the social activity feed. Music DNA and Yearbook show independent track rankings and trends; missing album tags remain unknown. Duplicate identity uses case-normalized artist, track, album and timestamp, so two otherwise identical same-second plays cannot be distinguished and edits to metadata may produce new entries. Clear imported history from the import view (native album events are kept). Do not clear history concurrently with another import.

Optional local exporter, with an authorized Last.fm API key having read access:

```powershell
$env:LASTFM_API_KEY = Read-Host 'Last.fm API key'
node scripts/spine-lastfm-export.mjs --user YOUR_USERNAME --out "$HOME\Downloads\lastfm-part-1.ndjson" --pages 5
Remove-Item Env:LASTFM_API_KEY
```

The exporter makes a bounded series of sequential requests and prints the fixed `--from` / `--to` Unix seconds and `--start` for the next export. For more pages, use those exact values with a new filename; a maximum of 100 pages per invocation applies. No API key goes into SPINE or a browser URL. No automatic retry on provider errors. A failed export is kept as `.partial` and should not be mistaken for a complete one; inspect/remove it before retry. The key must not be committed or pasted into chat. Do not commit any private exports.

## Yearbook

Select a UTC calendar year. Native album counts and Last.fm scrobbles are displayed separately, with monthly activity, top albums/artists/genres and imported track rankings. Metrics are counts of recorded events, not listening duration. Current year is year-to-date; previous years are calendar intervals, not a claim that the user's history is complete. No fake sample data.

## Validation

Run Pint, ArchiveStudioTest, the full PHPUnit and pnpm check suites before deploying. Apply the additive migration before opening the new views. Test two distinct accounts and a mobile viewport. Verify that completing a session twice creates only one event per chosen record, import the same sample twice, and compare the Yearbook for a year with known dates. Back up PostgreSQL before migration. Rollback removes the new tables and purchase fields, so do not roll back a populated database without a backup.
