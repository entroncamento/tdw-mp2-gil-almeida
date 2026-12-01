<?php

namespace App\Services\MusicBrainz;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use InvalidArgumentException;
use RuntimeException;

class ArtistDiscographyClient
{
    public const PAGE_SIZE = 10;

    public function page(string $artist, int $offset): array
    {
        if (! Str::isUuid($artist) || $offset < 0) {
            throw new InvalidArgumentException('Invalid discography parameters.');
        }

        $contact = config('services.musicbrainz.contact');
        if (! is_string($contact) || trim($contact) === '') {
            throw new RuntimeException('MusicBrainz contact is missing.');
        }

        $payload = app(MusicBrainzTransport::class)->send(
            fn () => Http::baseUrl(config('services.musicbrainz.base_url'))
                ->acceptJson()
                ->withHeaders(['User-Agent' => "Rotation/0.1.0 ($contact)"])
                ->connectTimeout(5)
                ->timeout(config('services.musicbrainz.timeout'))
                ->get('/release-group', [
                    'artist' => strtolower($artist),
                    'type' => 'album|ep',
                    'inc' => 'artist-credits',
                    'fmt' => 'json',
                    'limit' => self::PAGE_SIZE,
                    'offset' => $offset,
                ])
        )->throw()->json();

        if (! is_array($payload)
            || ! is_int($payload['release-group-count'] ?? null)
            || $payload['release-group-count'] < 0
            || ($payload['release-group-offset'] ?? null) !== $offset
            || ! is_array($payload['release-groups'] ?? null)
            || ! array_is_list($payload['release-groups'])
            || count($payload['release-groups']) > self::PAGE_SIZE
            || count($payload['release-groups']) > max(0, $payload['release-group-count'] - $offset)
            || ($payload['release-groups'] === [] && $offset < $payload['release-group-count'])) {
            throw new RuntimeException('Invalid MusicBrainz discography page.');
        }

        $ids = [];
        foreach ($payload['release-groups'] as $group) {
            if (! is_array($group)
                || ! is_string($group['id'] ?? null)
                || ! Str::isUuid($group['id'])
                || ! is_string($group['title'] ?? null)
                || trim($group['title']) === ''
                || isset($ids[strtolower($group['id'])])) {
                throw new RuntimeException('Invalid MusicBrainz discography item.');
            }
            $ids[strtolower($group['id'])] = true;
        }

        return $payload;
    }
}
