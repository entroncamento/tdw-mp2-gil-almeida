<?php

namespace App\Services\Archive;

use Illuminate\Support\Facades\DB;

class ArtistTrackListening
{
    public function summary(int $user, string $artist, array $visibleAlbums, ?string $since = null, ?string $bucket = null): array
    {
        // Imports have names and titles only. Resolve against known local tracklists
        // and reject homonyms or matches to multiple recording/release-group pairs.
        $sql = <<<'SQL'
            WITH artist_identity AS (
                SELECT a.id, lower(a.name) AS name
                FROM artists a
                WHERE a.musicbrainz_id = ?
                  AND NOT EXISTS (
                    SELECT 1 FROM artists other
                    WHERE other.id <> a.id AND lower(other.name) = lower(a.name)
                  )
            ), scrobbles AS (
                SELECT s.id, s.track AS track_title, s.album AS album_title, s.played_at,
                       lower(s.track) AS track, lower(s.album) AS album
                FROM lastfm_scrobbles s
                JOIN artist_identity a ON lower(s.artist) = a.name
                WHERE s.user_id = ? AND s.played_at >= coalesce(?::timestamptz, '-infinity'::timestamptz)
            ), eligible_tracks AS (
                SELECT DISTINCT a.musicbrainz_id::text AS album_mbid, rec.musicbrainz_id::text AS recording_mbid,
                       album_name.title AS album, track_name.title AS track
                FROM albums a
                JOIN releases r ON r.album_id = a.id
                JOIN release_media m ON m.release_id = r.id
                JOIN tracks t ON t.medium_id = m.id
                JOIN recordings rec ON rec.id = t.recording_id
                CROSS JOIN LATERAL (VALUES (lower(a.title)), (lower(r.title))) album_name(title)
                CROSS JOIN LATERAL (VALUES (lower(t.title)), (lower(rec.title))) track_name(title)
                WHERE EXISTS (
                    SELECT 1 FROM album_artists c
                    JOIN artist_identity artist ON artist.id = c.artist_id
                    WHERE c.album_id = a.id
                )
            ), resolved AS (
                SELECT s.id, min(t.recording_mbid) AS recording_mbid, min(t.album_mbid) AS album_mbid
                FROM scrobbles s
                JOIN eligible_tracks t ON s.album = t.album AND s.track = t.track
                GROUP BY s.id
                HAVING count(DISTINCT t.recording_mbid) = 1 AND count(DISTINCT t.album_mbid) = 1
            )
            SELECT (SELECT count(*) FROM scrobbles) AS plays,
                   count(*) AS matched_plays,
                   count(DISTINCT recording_mbid) AS tracks,
                   count(DISTINCT album_mbid) AS albums,
                   json_agg(DISTINCT album_mbid) AS heard
            SQL;
        $bindings = [strtolower($artist), $user, $since];
        if ($bucket !== null) {
            $sql .= <<<'SQL'
                , (SELECT json_agg(rows ORDER BY rows.count DESC, rows.title, rows.mbid) FROM (
                    SELECT r.recording_mbid AS mbid, coalesce(min(rec.title), min(s.track_title)) AS title, count(*) AS count
                    FROM scrobbles s LEFT JOIN resolved r ON r.id = s.id
                    LEFT JOIN recordings rec ON rec.musicbrainz_id = r.recording_mbid::uuid
                    GROUP BY r.recording_mbid, CASE WHEN r.recording_mbid IS NULL THEN s.track END
                    ORDER BY count DESC, title, mbid LIMIT 25
                ) rows) AS track_rows
                , (SELECT json_agg(rows ORDER BY rows.count DESC, rows.title, rows.mbid) FROM (
                    SELECT r.album_mbid AS mbid, coalesce(min(a.title), min(s.album_title)) AS title, count(*) AS count
                    FROM scrobbles s LEFT JOIN resolved r ON r.id = s.id
                    LEFT JOIN albums a ON a.musicbrainz_id = r.album_mbid::uuid
                    WHERE s.album IS NOT NULL
                    GROUP BY r.album_mbid, CASE WHEN r.album_mbid IS NULL THEN s.album END
                    ORDER BY count DESC, title, mbid LIMIT 25
                ) rows) AS album_rows
                , (SELECT json_agg(rows ORDER BY rows.date) FROM (
                    SELECT to_char(date_trunc(?, played_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS date, count(*) AS count
                    FROM scrobbles GROUP BY 1
                ) rows) AS trend
                SQL;
            $bindings[] = $bucket;
        }
        $result = DB::selectOne($sql.' FROM resolved', $bindings);

        $summary = [
            'plays' => (int) $result->plays,
            'matched_plays' => (int) $result->matched_plays,
            'tracks' => (int) $result->tracks,
            'albums' => (int) $result->albums,
            'heard' => array_values(array_intersect($visibleAlbums, json_decode($result->heard ?? '[]', true, flags: JSON_THROW_ON_ERROR))),
        ];
        if ($bucket !== null) {
            foreach (['track_rows', 'album_rows', 'trend'] as $field) {
                $summary[$field] = json_decode($result->$field ?? '[]', true, flags: JSON_THROW_ON_ERROR);
            }
        }

        return $summary;
    }
}
