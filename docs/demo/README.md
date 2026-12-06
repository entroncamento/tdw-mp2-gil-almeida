# SPINE evaluation data

Use a disposable local database or a dedicated evaluation database. The regular database seeder leaves these accounts out. The evaluation seeder requires explicit activation, uses only local catalogue fixtures and creates three reserved accounts in one transaction. If an email or username already belongs to an account outside this installation, it aborts. Running it again on the same database keeps the existing demo data, including any actions performed during the demonstration.

## Install on a disposable database

From the repository root, open a Bash-compatible shell where the Laravel dependencies and connection to the disposable PostgreSQL instance are configured. Enter three passwords, each at least 12 characters and at most 72 bytes. The prompts hide input. Use a private channel to share the evaluation password.

```bash
cd backend
read -rsp 'Main account password: ' SPINE_DEMO_MAIN_PASSWORD; printf '\n'
read -rsp 'Friend account password: ' SPINE_DEMO_FRIEND_PASSWORD; printf '\n'
read -rsp 'Guest account password: ' SPINE_DEMO_GUEST_PASSWORD; printf '\n'
export SPINE_DEMO_MAIN_PASSWORD SPINE_DEMO_FRIEND_PASSWORD SPINE_DEMO_GUEST_PASSWORD
php artisan migrate
SPINE_DEMO_ENABLED=true php artisan db:seed --class='Database\Seeders\EvaluationSeeder'
unset SPINE_DEMO_MAIN_PASSWORD SPINE_DEMO_FRIEND_PASSWORD SPINE_DEMO_GUEST_PASSWORD
```

On an already provisioned evaluation-only Render database, migrations must be current. A paid web-service shell can run the same seed command from `/app` with `--force`. If needed, add the three password variables temporarily in the new service's **Environment**, without putting their values in Git or a shell command. The Render Free web service has no shell. This seeder is separate from application startup and migrations. [Render Free limitations](https://render.com/docs/free)

| Account | Sign-in email | Public URL |
|---|---|---|
| Alex, evaluation | `spine_demo_main@spine-demo.invalid` | `/user/spine_demo_main` |
| Jo, accepted friend | `spine_demo_friend@spine-demo.invalid` | `/user/spine_demo_friend` |
| Sam, pending connection | `spine_demo_guest@spine-demo.invalid` | `/user/spine_demo_guest` |

## Capture sequence

1. **Unread activity and Friends**. After signing in as Alex, capture the dot in the header before opening `/friends`. Open **Received** and **Sent**, showing messages and the Pending, Saved, Listened and Dismissed states. Alex has an accepted friendship with Jo and an incoming request from Sam. Jo has an outgoing request to Sam; the three accounts use a separate pair for each distinct friendship state.
2. **Live handoff**. In a separate browser profile, sign in as Jo and open **O Monstro Precisa de Amigos** at `/albums/b1019132-ba70-360c-b314-6b58521a812b`. Choose **Recommend to a friend**, select Alex and add a message. Return to Alex's session and wait for the notification poll. Review the new entry in **Received** and optionally save it or log a listen.
3. **Physical shelf and ratings**. Open `/library?view=collection` for the Shelf and `/library?view=collection&layout=list` for the four copies, including the two copies of the same Sweet Trip CD. Use **Open album** from the Shelf, or open a record and choose the edition listed below. If the suggested 3D edition differs, use **Use this edition in the 3D viewer**, then **3D object**. Capture `/library?view=ratings` for the four ratings and `/library` for the wishlist.
4. **Archive and import**. Capture `/archive?view=diary`, `/archive?view=dna` and `/archive?view=yearbook`. The six months are anchored to the date of the first seed. Open the Sweet Trip artist link from the CD's album page, then **Your listening** for album listens and the synthetic track scrobbles. Use [lastfm-sample.csv](lastfm-sample.csv) at `/archive?view=import` to demonstrate the upload with three additional synthetic rows. The deployed import worker must be running.
5. **Public profile and comments**. Open `/user/spine_demo_main` in a private window to capture the ordered favourites, the public list and Jo's profile comment. Alex can see the private list and remove the profile comment. The Sweet Trip album page has a separate comment by Sam. From Alex's Friends page, Jo's name opens a second public profile.

| Viewer | Album path | Edition to select |
|---|---|---|
| CD jewel case | `/albums/a2262a54-b93a-3711-a868-32939624fef5` | Sweet Trip, US CD, Darla DRL 136. [MusicBrainz edition](https://musicbrainz.org/release/3cefa359-a572-4bc8-b7c3-e69a542bc5e2) |
| Vinyl sleeve | `/albums/48140466-cff6-3222-bd55-63c27e43190d` | Portishead, 12-inch vinyl, Go! Beat 828 522-1. [MusicBrainz edition](https://musicbrainz.org/release/f3f1fbda-df20-4ee3-af8b-b64ebf9605cf) |
| Cassette | `/albums/e75c0549-ad55-39e3-8025-c72c5d4a3c5d` | Radiohead, US cassette, Capitol C4 7243 5 27753 4 7. [MusicBrainz edition](https://musicbrainz.org/release/1c10e255-c03f-4e60-b957-7a86e71faa59) |

The catalogue fixture is a trimmed MusicBrainz snapshot with release groups, artist credits, edition tracks and metadata. It includes the three editions above and the SPINE editorial picks [O Monstro Precisa de Amigos](https://musicbrainz.org/release-group/b1019132-ba70-360c-b314-6b58521a812b) and [Space 1.8](https://musicbrainz.org/release-group/2458a981-bc0e-4359-8f3b-b53c25ed4830). The fixture contains identifiers and metadata. Covers and scans are resolved normally from Cover Art Archive during browsing. [MusicBrainz data licence](https://musicbrainz.org/doc/About/Data_License)
