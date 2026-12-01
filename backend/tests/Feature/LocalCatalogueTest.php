<?php

namespace Tests\Feature;

use App\Models\Album;
use App\Models\Artist;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class LocalCatalogueTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/catalogue/local-search';

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        Http::fake();
    }

    public function test_local_search_matches_title_and_artist_without_upstream(): void
    {
        $album = Album::factory()->create(['title' => 'Around the Fur']);
        $artist = Artist::factory()->create(['name' => 'Deftones']);
        $album->artists()->attach($artist->id, ['position' => 0, 'credited_name' => 'The Deftones', 'join_phrase' => '']);
        Album::factory()->create(['title' => 'Unrelated']);

        foreach (['AROUND THE FUR', 'deftones', 'The Deftones'] as $term) {
            $this->getJson(self::API.'?'.http_build_query(['query' => $term]))
                ->assertOk()->assertJsonPath('meta.total', 1)
                ->assertJsonPath('meta.source', 'local')->assertJsonPath('meta.partial', true)
                ->assertJsonPath('data.0.id', $album->musicbrainz_id)
                ->assertJsonPath('data.0.artist-credit.0.name', 'The Deftones');
        }
        Http::assertNothingSent();
    }

    public function test_scope_excludes_secondary_types_in_main_mode(): void
    {
        Album::factory()->create(['title' => 'Studio', 'secondary_types' => null]);
        Album::factory()->create(['title' => 'Live', 'secondary_types' => ['Live']]);
        Album::factory()->create(['title' => 'Single', 'primary_type' => 'Single']);
        $this->getJson(self::API)->assertOk()->assertJsonPath('meta.total', 1)
            ->assertJsonPath('data.0.title', 'Studio');
        $this->getJson(self::API.'?scope=all')->assertOk()->assertJsonPath('meta.total', 2);
        Http::assertNothingSent();
    }

    public function test_local_pagination_and_order_are_deterministic(): void
    {
        $first = Album::factory()->create(['title' => 'Alpha']);
        $second = Album::factory()->create(['title' => 'Alpha']);
        Album::factory()->create(['title' => 'Zulu']);
        $this->getJson(self::API.'?limit=1')->assertOk()->assertJsonPath('meta.total', 3)
            ->assertJsonPath('data.0.id', $first->musicbrainz_id);
        $this->getJson(self::API.'?limit=1&offset=1')->assertOk()->assertJsonPath('meta.offset', 1)
            ->assertJsonPath('data.0.id', $second->musicbrainz_id);
        $this->getJson(self::API.'?offset=3')->assertOk()->assertJsonCount(0, 'data');
        Http::assertNothingSent();
    }

    public function test_search_treats_special_characters_literally(): void
    {
        $album = Album::factory()->create(['title' => '100%_Real']);
        Album::factory()->create(['title' => 'Other']);
        $this->getJson(self::API.'?query=%25_')->assertOk()->assertJsonPath('meta.total', 1)
            ->assertJsonPath('data.0.id', $album->musicbrainz_id);
        $this->getJson(self::API.'?query=absent')->assertOk()->assertJsonPath('meta.total', 0)
            ->assertJsonPath('meta.partial', true)->assertJsonCount(0, 'data');
        Http::assertNothingSent();
    }

    public function test_invalid_parameters_are_rejected(): void
    {
        foreach (['limit=101', 'offset=-1', 'scope=invalid', 'query[]=x'] as $query) {
            $this->getJson(self::API.'?'.$query)->assertUnprocessable();
        }
        Http::assertNothingSent();
    }
}
