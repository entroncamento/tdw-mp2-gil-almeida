# SPINE — Archive expansion

The authenticated Archive hub (`/archive`) adds five independent views. The academic/no-Laravel build retains the original routes and behaviour. Artist pages use `/artists/:mbid`; the album detail links to credited artist IDs through the local index and to the selected edition's wishlist.

## Data and scope

- Artist Archive: local release groups, chronological order, main/all and heard/unheard filters; repeat listens and ratings belong to the active account. The catalogue is partial and is not automatically expanded on read.
- Listening Diary: UTC month/day calendar with repeat events and unique albums, plus private per-event notes. Existing listening-event creation remains in the album and library workflows.
- Listening Club: current accepted friendships only, separate opt-in flags for listening activity and high-rating overlap. Shared activity includes album, friend display name and date, never private notes, email, collection or exact scores. Overlap counts albums both accounts rated 8–10 (not a compatibility percentage). Sharing can be revoked in the hub. Recommendations and genre suggestions reuse the existing social endpoints; full actions remain in Friends.
- Collection Intelligence: statistics and globally paginated copy list, decade/genre filters, manual spine colour and condition per copy. Decade is the album's first-release decade; genre counts overlap. Edition wishlist is keyed by user and specific release, independent of the album wishlist. An explicit save of a missing selected edition can import it via the existing CatalogueService; reads/deletes stay local. The existing physical shelf is unchanged.
- Music DNA: lifetime counts, average rating and distribution, artists and genres weighted by actual listening events, monthly counts and leading artist/genre over 12 calendar months. Genre coverage is disclosed; unknown metadata does not become guessed preferences.

## Verification

Run `php artisan test --filter=ArchiveTest`, the full backend suite, and `pnpm check`. Run the migration before using the archive endpoints in production-local. No dependencies were added. HTTP endpoints use Sanctum, the existing account precondition, no-store responses for successful private reads, and the shared write throttle. The migration is additive and existing records are retained; rolling it back removes the new metadata and edition wishlist.

Manual acceptance: verify an artist with repeat credits, two diary events on the same day, two accounts with pending/accepted/removed friendships and revoked sharing, two copies of one release with different conditions and colours, a separate edition wishlist, and a user with no listening history. Test the hub at 320px and on desktop. Check browser back from an album opened in the archive. Confirm that local archive reads do not request MusicBrainz (cover artwork requests are separate).
