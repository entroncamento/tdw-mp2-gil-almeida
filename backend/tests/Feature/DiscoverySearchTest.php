<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class DiscoverySearchTest extends TestCase
{
    public function test_browsing_two_equivalent_results_makes_one_metadata_request(): void
    {
        $album = ['id' => 42, 'title' => 'White Pony', 'artist' => ['name' => 'Deftones'], 'record_type' => 'album'];
        Http::preventStrayRequests();
        Http::fake(['api.deezer.com/search/album*' => Http::response(['data' => [$album, $album]])]);
        $path = '/api/v1/catalogue/discovery/search?q=deftones';
        $this->getJson($path)->assertOk()->assertJsonCount(1, 'items')->assertJsonPath('items.0.id', 'dz-42');
        $this->getJson($path)->assertOk();
        Http::assertSentCount(1);
    }

    public function test_partial_artist_and_title_find_ep_with_either_apostrophe(): void
    {
        $rows = [
            ['id' => 1, 'title' => 'The Complete Billie Holiday', 'artist' => ['name' => 'Billie Holiday'], 'record_type' => 'album'],
            ['id' => 2, 'title' => 'dont smile at me', 'artist' => ['name' => 'Billie Eilish'], 'record_type' => 'ep'],
            ['id' => 3, 'title' => 'dont smile at me', 'artist' => ['name' => 'Billie Tribute'], 'record_type' => 'single'],
        ];
        Http::fake(['api.deezer.com/search/album*' => Http::response(['data' => $rows])]);
        foreach (["billie don't smile at me", 'Billie Eilish don’t smile at me'] as $query) {
            $this->getJson('/api/v1/catalogue/discovery/search?'.http_build_query(['q' => $query, 'scope' => 'main']))
                ->assertOk()->assertJsonCount(1, 'items')->assertJsonPath('items.0.id', 'dz-2');
        }
    }

    public function test_spotify_album_link_searches_by_title(): void
    {
        $url = 'https://open.spotify.com/album/7fRrTyKvE4Skh93v97gtcU';
        Http::preventStrayRequests();
        Http::fake([
            'open.spotify.com/oembed*' => Http::response(['title' => 'dont smile at me']),
            'api.deezer.com/search/album*' => Http::response(['data' => [
                ['id' => 2, 'title' => 'dont smile at me', 'artist' => ['name' => 'Billie Eilish'], 'record_type' => 'ep'],
            ]]),
        ]);
        $this->getJson('/api/v1/catalogue/discovery/search?'.http_build_query(['q' => $url.'?si=example', 'scope' => 'main']))
            ->assertOk()->assertJsonPath('items.0.id', 'dz-2');
        Http::assertSent(fn ($request) => ($request['q'] ?? null) === 'dont smile at me');
    }

    public function test_provider_failure_does_not_count_as_zero_albums(): void
    {
        Http::fake(['api.deezer.com/search/album*' => Http::response(['error' => ['code' => 4]])]);
        $this->getJson('/api/v1/catalogue/discovery/search?q=radiohead')->assertServiceUnavailable();
    }
}
