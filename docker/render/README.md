# SPINE evaluation on Render

Use the `delivery/render-spine` branch to create a separate deployment with a fresh PostgreSQL 18 database. Leave the existing Rotation service, its branch, domains and database in place. Both React and Laravel are served by the Docker web service at the same origin. Render terminates TLS. The web service derives `APP_URL` from its Render URL and uses database-backed sessions and queues. PostgreSQL accepts private-network connections only.

## Select one Blueprint

| Blueprint Path | Resources | Evaluation impact |
|---|---|---|
| `render.free.yaml` | Free Web Service and Free Postgres; a supervised worker runs inside the web service | Imports and ranking refresh can progress while the web instance is awake. Jobs and upload chunks live in PostgreSQL. Sleep, restarts or redeploys can interrupt processing until the next wake-up. Use a small synthetic CSV for the assessment. |
| `render.yaml` | Starter Web Service, Starter Background Worker and paid PostgreSQL | Dedicated queue processing continues without browser traffic. The web service runs migrations in Render's pre-deploy step. Both services build the same Dockerfile from the selected branch. |

Render's free web service sleeps after 15 minutes without inbound traffic and can take about a minute to wake up. It shares 750 free instance hours per workspace each month. Free PostgreSQL is limited to 1 GB, expires after 30 days, has no managed backups and is limited to one active free database per workspace. Check the expiry covers the grading date and whether Rotation already uses that slot. In the free Blueprint, migrations run at web startup before Nginx accepts traffic. Neither Blueprint needs a persistent disk or an additional queue service. [Render free tier](https://render.com/docs/free)

## Publish the evaluation branch

From the repository root, review the committed branch. Run the push yourself only when ready.

```sh
git switch delivery/render-spine
git log -1 --oneline
git diff --stat origin/main...HEAD
git push -u origin delivery/render-spine
```

In the Render Dashboard:

1. Select **New → Blueprint**, connect the GitHub repository and select **delivery/render-spine**. Set **Blueprint Path** to the chosen file from the table. Use a new Blueprint name, such as **SPINE Evaluation**.
2. Verify the plan only creates the new `spine-evaluation` resources and the separate environment group. If any proposed action updates Rotation or attaches to its database, cancel. For the free option verify the plan contains no paid resource. Review the quoted price before confirming a paid plan.
3. Enter a contact address you control for each `MUSICBRAINZ_CONTACT` prompt. Render generates the shared encryption secret and wires the private database URL. To enable AI recommendations, add `GROQ_API_KEY` to the new web service's **Environment**. Without it, the recommendation flow can use the catalogue fallback. CSV imports do not need a Last.fm API key.
4. Wait for the new web deployment to become live. Copy the exact HTTPS URL from the new **Web Service Overview**. The intended URL is `https://spine-evaluation.onrender.com/`; use the actual assigned address if Render adds a suffix.
5. On later updates, deploy the same commit to the new web service and, for the paid Blueprint, the worker. Deploy web first so the migration finishes before the new worker is started. Keep migrations compatible with the previous version while the old worker is live.

## Acceptance before sharing the URL

```sh
BASE=https://spine-evaluation.onrender.com
curl -fsS "$BASE/up"
curl -fsS "$BASE/library" -o /dev/null
curl -fsS -o /dev/null -w '%{http_code}\n' +  -H 'Accept: application/json' "$BASE/api/v1/auth/me"
```

The last command should return `401`. Use the real service URL in these commands. In a private browser window, register a fresh evaluation account with an email address under your control and a randomly generated password. Keep the password out of Git and out of the report. Sign out and sign in again to check the session.

From Explore open an album, save it, log a listen, rate it and add a physical edition. Check Library, refresh the album URL, and check Music DNA. For the import, save this example as `evaluation-scrobbles.csv` outside the repository and upload it under **Archive → Music DNA → Import Last.fm**.

```csv
artist,album,track,timestamp
Sweet Trip,Velocity : Design : Comfort,Dsco,1733054400
Sweet Trip,Velocity : Design : Comfort,Dsco,1733054460
```

After the upload is accepted, close the tab and check the new service logs for the job. Reopen the import view and verify completion and the two imported records. Check the scrobble totals in Music DNA and Sweet Trip's **Your listening → All time**. Repeat the import to check deduplication. On the free plan, a sleeping service must wake before its embedded worker can continue. Retest at the actual Render endpoint if a large import is part of the assessment; the container accepted 44 MB locally.

Share the exact HTTPS URL, the evaluation email and the password privately after these checks pass. Use only synthetic evaluation data. Keep Rotation running throughout; the professor can use the new URL directly.
