<?php

namespace App\Services\Archive;

use Illuminate\Support\Carbon;

final class ScrobbleRow
{
    public static function make(int $user, array $record, int $latest): ?array
    {
        $artist = trim($record['artist']);
        $track = trim($record['track']);
        $album = trim($record['album'] ?? '');
        $uts = (int) $record['uts'];

        foreach ([$artist, $track, $album] as $text) {
            if (! mb_check_encoding($text, 'UTF-8') || mb_strlen($text) > 512 || str_contains($text, "\0")) {
                return null;
            }
        }

        if ($artist === '' || $track === '' || $uts < 1 || $uts > $latest) {
            return null;
        }

        return [
            'user_id' => $user,
            'fingerprint' => hash('sha256', json_encode([$uts, mb_strtolower($artist), mb_strtolower($track), mb_strtolower($album)], JSON_THROW_ON_ERROR)),
            'artist' => $artist,
            'track' => $track,
            'album' => $album === '' ? null : $album,
            'played_at' => Carbon::createFromTimestampUTC($uts)->toIso8601String(),
        ];
    }
}
