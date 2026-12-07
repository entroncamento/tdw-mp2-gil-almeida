# SPINE backoffice

`/admin` checks the Laravel session and `SPINE_ADMIN_USER_ID` on every administrative API request. Use the existing numeric ID of the intended administrator. The Owner badge is independent of permission.

| Tool | What it provides |
|---|---|
| `/admin` | Account, badge, catalogue, comment and failed import counts, with recent accounts and administrative changes. |
| `/admin/users` and `/admin/users/:id` | Server-side search, filters and pagination. Identity, profile correction, badge actions, totals, suspension and reactivation. |
| `/admin/badges` | Badge criteria and holders, with a direct route to each account's badges. |
| `/admin/catalogue` and `/admin/catalogue/:kind/:mbid` | Artist, album and edition search, public records, edition cover status, and explicit MusicBrainz refresh. |
| `/admin/moderation` | Album and profile comments, exact account filter from a user detail, removal with reason. |
| `/admin/operations` | Import status and counters, queue count, worker verification through a queued probe. |
| `/admin/activity` | Administrator, action, target, time and reason. Links open the relevant management screen or affected public content. |

The detail screen shows counts of favourites, lists, friends, recommendations and listening data. Use the visitor profile for favourites and public lists. Users manage their lists, favourites, friendships and recommendations in their own account. The backoffice omits private list contents, recommendation messages, listening records, CSV contents, upload filenames and secrets. Failed imports can be submitted again by their owners using the existing CSV import flow, which deduplicates already saved rows. The worker probe proves that a worker processed the catalogue queue at the reported time.

## Test locally

Use a disposable PostgreSQL 18 instance and test credentials. With the isolated Laravel test environment configured according to [CI](../.github/workflows/ci.yml), run:

```sh
pnpm check
cd backend
composer test -- --filter=BackofficeTest
```

For a local browser check, build the existing Render image and run it against a disposable PostgreSQL service. The following commands use an isolated Docker network. Set `SPINE_ADMIN_USER_ID` to the numeric ID of a test account from the same database. For the demo seed, see [evaluation data](demo/README.md).

```sh
docker build -f docker/render/Dockerfile -t spine-backoffice:test .
docker network create spine-backoffice-test
docker run -d --name spine-backoffice-db --network spine-backoffice-test -e POSTGRES_USER=spine -e POSTGRES_DB=spine_qa -e POSTGRES_PASSWORD=local-test-only postgres:18
docker exec spine-backoffice-db pg_isready -U spine -d spine_qa
export DB_URL=postgresql://spine:local-test-only@spine-backoffice-db:5432/spine_qa
export SPINE_APP_KEY="$(openssl rand -base64 32)"
docker run --rm --network spine-backoffice-test -e DB_CONNECTION=pgsql -e DB_URL -e SPINE_APP_KEY spine-backoffice:test migrate
docker run -d --name spine-backoffice-web --network spine-backoffice-test -p 127.0.0.1:19531:10000 \
  -e DB_CONNECTION=pgsql -e DB_URL -e SPINE_APP_KEY -e SPINE_ADMIN_USER_ID \
  -e APP_URL=http://localhost:19531 -e SESSION_DRIVER=database -e CACHE_STORE=database -e QUEUE_CONNECTION=database \
  -e SPINE_EMBEDDED_WORKER=true -e MUSICBRAINZ_CONTACT spine-backoffice:test
```

Once the test account exists, export its numeric ID and recreate only the test web container if the variable was absent at startup. Open `http://localhost:19531/admin`.

## Publish on Render

1. Inspect the change and run the checks above. Commit and push the reviewed change to the branch connected to the Render service.
2. In Render **Environment**, set `SPINE_ADMIN_USER_ID` to the ID of the existing administrator on that database. Keep database-backed sessions so suspension revokes sessions immediately. Retain the current application key and database settings.
3. Deploy the reviewed commit from **Manual Deploy → Deploy a specific commit**. The free setup runs migrations at web startup and starts its worker there. The paid Blueprint runs migrations in its pre-deploy step and uses a separate worker.
4. Check `/up`, sign in as the configured administrator and open `/admin`. Confirm a non-admin receives 403 on the administrative API, and test Operations using a worker probe. [Render runbook](../docker/render/README.md)

The migration adds suspension fields to users and a separate administrative audit table. It leaves existing profile badges, collections and accounts intact.
