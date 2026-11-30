<?php

namespace App\Services\MusicBrainz;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use RuntimeException;

class MusicBrainzSearchClient
{
    public function releaseGroups(string $query, int $limit, int $offset): array
    {
        $contact = config('services.musicbrainz.contact');

        if (! is_string($contact) || trim($contact) === '') {
            throw new RuntimeException('MusicBrainz contact is missing.');
        }

        $payload = app(MusicBrainzTransport::class)->send(
            fn () => Http::baseUrl(config('services.musicbrainz.base_url'))
                ->acceptJson()
                ->withHeaders([
                    'User-Agent' => "Rotation/0.1.0 ($contact)",
                ])
                ->connectTimeout(5)
                ->timeout(config('services.musicbrainz.timeout'))
                ->get('/release-group', [
                    'query' => $query,
                    'fmt' => 'json',
                    'limit' => $limit,
                    'offset' => $offset,
                ])
        )->throw()->json();

        if (! is_array($payload)
            || ! is_int($payload['count'] ?? null)
            || $payload['count'] < 0
            || ($payload['offset'] ?? null) !== $offset
            || ! is_array($payload['release-groups'] ?? null)
            || ! array_is_list($payload['release-groups'])
            || count($payload['release-groups']) > $limit
            || count($payload['release-groups']) > $payload['count']) {
            throw new RuntimeException('Invalid MusicBrainz search response.');
        }

        foreach ($payload['release-groups'] as $group) {
            if (! is_array($group)
                || ! is_string($group['id'] ?? null)
                || ! Str::isUuid($group['id'])
                || ! is_string($group['title'] ?? null)) {
                throw new RuntimeException('Invalid MusicBrainz search result.');
            }
        }

        return $payload;
    }
}
