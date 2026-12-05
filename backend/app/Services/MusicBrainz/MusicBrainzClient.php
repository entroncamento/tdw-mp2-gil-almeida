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

    public function releaseGroup(string $mbid, bool $ratingsOnly = false, ?UpstreamDeadline $deadline = null): array
    {
        return $this->lookupReleaseGroup($mbid, $ratingsOnly ? 'ratings' : 'artist-credits+genres', $deadline, $ratingsOnly);
    }

    public function ratedAlbumCandidate(string $mbid, UpstreamDeadline $deadline): array
    {
        return $this->lookupReleaseGroup($mbid, 'ratings+artist-credits+releases', $deadline, true);
    }

    private function lookupReleaseGroup(string $mbid, string $includes, ?UpstreamDeadline $deadline, bool $shortTimeout): array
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
                ->when($deadline !== null, fn ($request) => $request->withoutRedirecting())
                ->withHeaders([
                    'User-Agent' => "Rotation/0.1.0 ($contact)",
                ])
                ->connectTimeout($deadline?->timeout(3) ?? 5)
                ->timeout($deadline?->timeout(3) ?? ($shortTimeout ? 3 : config('services.musicbrainz.timeout')))
                ->get('/release-group/'.$mbid, [
                    'inc' => $includes,
                    'fmt' => 'json',
                ]),
            $deadline,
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
