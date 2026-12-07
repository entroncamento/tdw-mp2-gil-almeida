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

    public function test_provider_failure_does_not_count_as_zero_albums(): void
    {
        Http::fake(['api.deezer.com/search/album*' => Http::response(['error' => ['code' => 4]])]);
        $this->getJson('/api/v1/catalogue/discovery/search?q=radiohead')->assertServiceUnavailable();
    }
}
