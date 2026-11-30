<?php

namespace App\Services\MusicBrainz;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use InvalidArgumentException;
use RuntimeException;

class MusicBrainzClient
{
    public function release(string $mbid): array
    {
        if (! Str::isUuid($mbid)) {
            throw new InvalidArgumentException('Invalid MusicBrainz ID.');
        }

        $mbid = strtolower($mbid);

        $contact = config('services.musicbrainz.contact');

        if (! is_string($contact) || trim($contact) === '') {
            throw new RuntimeException('MusicBrainz contact is missing.');
        }

        $response = app(MusicBrainzTransport::class)->send(
            fn () => Http::baseUrl(config('services.musicbrainz.base_url'))
                ->acceptJson()
                ->withHeaders([
                    'User-Agent' => "Rotation/0.1.0 ($contact)",
                ])
                ->connectTimeout(5)
                ->timeout(config('services.musicbrainz.timeout'))
                ->get('/release/'.$mbid, [
                    'inc' => 'recordings+release-groups+artist-credits+media+labels',
                    'fmt' => 'json',
                ])
        )->throw()->json();

        if (! is_array($response)) {
            throw new RuntimeException('Invalid MusicBrainz response.');
        }

        if (($response['id'] ?? null) !== $mbid) {
            throw new RuntimeException('Unexpected release ID.');
        }

        return $response;
    }

    public function releaseGroup(string $mbid): array
    {
        if (! Str::isUuid($mbid)) {
            throw new InvalidArgumentException('Invalid MusicBrainz ID.');
        }

        $mbid = strtolower($mbid);

        $contact = config('services.musicbrainz.contact');

        if (! is_string($contact) || trim($contact) === '') {
            throw new RuntimeException('MusicBrainz contact is missing.');
        }

        $response = app(MusicBrainzTransport::class)->send(
            fn () => Http::baseUrl(config('services.musicbrainz.base_url'))
                ->acceptJson()
                ->withHeaders([
                    'User-Agent' => "Rotation/0.1.0 ($contact)",
                ])
                ->connectTimeout(5)
                ->timeout(config('services.musicbrainz.timeout'))
                ->get('/release-group/'.$mbid, [
                    'inc' => 'artist-credits+genres',
                    'fmt' => 'json',
                ])
        )->throw()->json();

        if (! is_array($response)) {
            throw new RuntimeException('Invalid MusicBrainz response.');
        }

        if (($response['id'] ?? null) !== $mbid) {
            throw new RuntimeException('Unexpected release group ID.');
        }

        return $response;
    }
}
