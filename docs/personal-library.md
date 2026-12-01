# Personal library and social MVP

This version extends the authenticated Docker/Laravel application. The original academic frontend remains usable without the Laravel API when `VITE_AUTH_ENABLED` is unset. No new npm or Composer dependencies are needed.

## Use

- Album detail: save to listening queue, log a listen, rate 1–10 (or clear rating), recommend to an accepted friend.
- Edition picker: add a physical copy of the selected release, optionally with acquisition date and notes.
- Library: view wishlist, listening history, physical copies and ratings; remove records, edit copy metadata, filter by origin and friend's exact display name, sort by date or rating where supported.
- Friends: generate/rotate a private invite code, send/accept/decline/cancel requests, remove friends, receive/send recommendations, save or dismiss recommendations, log a credited listen. A recommended wishlist item also supports a credited listen.
- Similar albums: top 20 locally imported albums sharing genres with your own ratings of at least 8/10; excludes your rated, queued and listened albums. No calls to the external provider. This is a simple genre-overlap heuristic, not collaborative filtering.

## Data and access

Friendships store a canonical unordered pair and the requester. Uniqueness prevents duplicate and reciprocal requests. Only the recipient may accept a pending request. Invite codes are random UUIDs; rotating a code invalidates its previous value for future requests. No email directory is exposed. Removing a connection does not delete past recommendations. One recommendation per sender/recipient/album; re-sending does not reset its status or change the original message. A recommendation may be saved or dismissed while pending; saved and listened recommendations can record repeated listens. Saving an already-queued album preserves its original source. Recording a listen does not remove a wishlist entry. If a sender's account is deleted, recommendation records are removed and their nullable attribution references are cleared, not the recipient's personal records.

The social API is session-authenticated, has the account precondition used by the library, and shares the library write rate limit. Personal queries use the authenticated user; sender/recipient actions are scoped to their roles. The client sends CSRF tokens and never automatically retries writes. Partial collection edits send changed fields only. Account refresh on visibility and BroadcastChannel messages reduce stale cross-tab state; the server precondition is still the enforcement point. PostgreSQL transactions protect recommendation responses and accepted friendship checks. Source names are display names and may be non-unique. No public profiles or exposure of email addresses.

## Local verification

Run `docker compose exec app ./vendor/bin/pint`, `docker compose exec app php artisan test`, `pnpm check`. Run the migration on both local databases using the corresponding compose project. Start the production-like stack. Test with two disposable accounts in separate browser profiles, not two tabs sharing the same session. Generate a code in B, invite from A, accept in B. Recommend an imported album from A, save it in B, log an attributed listen, check wishlist and history, verify source filtering, rate an album, add two copies of one release, edit/remove one copy, and verify isolation. Re-run the existing library concurrency smoke script after migrating production-local.

## Boundaries

Local MVP only, not a public launch: HTTPS, password reset and email verification, mail delivery, blocking/reporting and abuse moderation, public deployment/backups, and load tests remain separate tasks. POST listen/copy creation is deliberately repeatable and has no idempotency key. A lost response can leave the result uncertain, so inspect the history before manually retrying. Offset pagination can shift under concurrent changes. Similar-album results are limited by imported genre metadata. No data migration of mock content into user accounts.
