<?php

namespace App\Services\MusicBrainz;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use RuntimeException;

class MusicBrainzSearchClient
{
    public function artist(string $mbid): array
    {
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
                ->get('/artist/'.$mbid, ['fmt' => 'json', 'inc' => 'genres+url-rels'])
        )->throw()->json();

        if (! is_array($payload) || ($payload['id'] ?? null) !== $mbid
            || ! is_string($payload['name'] ?? null) || trim($payload['name']) === '') {
            throw new RuntimeException('Invalid MusicBrainz artist response.');
        }

        return $payload;
    }

    public function releaseGroups(string $query, int $limit, int $offset, ?UpstreamDeadline $deadline = null): array
    {
        $contact = config('services.musicbrainz.contact');

        if (! is_string($contact) || trim($contact) === '') {
            throw new RuntimeException('MusicBrainz contact is missing.');
        }

        $timeout = (float) config('services.musicbrainz.timeout');
        $payload = app(MusicBrainzTransport::class)->send(
            fn () => Http::baseUrl(config('services.musicbrainz.base_url'))
                ->acceptJson()
                ->when($deadline !== null, fn ($request) => $request->withoutRedirecting())
                ->withHeaders(['User-Agent' => "Rotation/0.1.0 ($contact)"])
                ->connectTimeout($deadline?->timeout(3) ?? 5)
                ->timeout($deadline?->timeout(min(4, $timeout)) ?? $timeout)
                ->get('/release-group', [
                    'query' => $query,
                    'fmt' => 'json',
                    'limit' => $limit,
                    'offset' => $offset,
                ]),
            $deadline,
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

    public function releases(string $mbid, int $limit, int $offset): array
    {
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
                ->get('/release', [
                    'release-group' => $mbid,
                    'fmt' => 'json',
                    'limit' => $limit,
                    'offset' => $offset,
                    'inc' => 'media',
                ])
        )->throw()->json();

        if (! is_array($payload)
            || ! is_int($payload['release-count'] ?? null)
            || $payload['release-count'] < 0
            || ($payload['release-offset'] ?? null) !== $offset
            || ! is_array($payload['releases'] ?? null)
            || ! array_is_list($payload['releases'])
            || count($payload['releases']) > $limit
            || count($payload['releases']) > max(0, $payload['release-count'] - $offset)
            || ($payload['releases'] === [] && $offset < $payload['release-count'])) {
            throw ValidationException::withMessages([
                'releases' => 'Invalid MusicBrainz release browse response.',
            ]);
        }

        $ids = [];

        foreach ($payload['releases'] as $release) {
            if (! is_array($release)
                || ! is_string($release['id'] ?? null)
                || ! Str::isUuid($release['id'])
                || ! is_string($release['title'] ?? null)
                || trim($release['title']) === ''
                || isset($ids[strtolower($release['id'])])) {
                throw ValidationException::withMessages([
                    'releases' => 'Invalid MusicBrainz release browse item.',
                ]);
            }

            $ids[strtolower($release['id'])] = true;
        }

        return $payload;
    }
}
