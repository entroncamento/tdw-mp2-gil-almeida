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

    public function test_explicit_musical_search_includes_soundtracks_outside_the_main_album_scope(): void
    {
        $soundtrack = Album::factory()->create([
            'title' => 'Stage Musical', 'primary_type' => 'Other', 'secondary_types' => ['Soundtrack', 'Live'],
        ]);
        Album::factory()->create(['title' => 'Stage Musical', 'secondary_types' => ['Live']]);

        $this->getJson(self::API.'?query=Stage%20Musical')->assertOk()->assertJsonPath('meta.total', 1)
            ->assertJsonPath('data.0.id', $soundtrack->musicbrainz_id);
        $this->getJson(self::API)->assertOk()->assertJsonPath('meta.total', 0);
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

    public function test_explicit_sorts_order_the_full_set_before_pagination(): void
    {
        $alpha = Album::factory()->create(['title' => 'Set A', 'first_release_date' => '1990']);
        $beta = Album::factory()->create(['title' => 'Set B', 'first_release_date' => '2010-01']);
        $gamma = Album::factory()->create(['title' => 'Set C', 'first_release_date' => '2010-12']);
        $delta = Album::factory()->create(['title' => 'Set D', 'first_release_date' => null]);
        foreach ([[$alpha, 'Zebra'], [$beta, 'Aardvark'], [$gamma, 'Aardvark']] as [$album, $credit]) {
            $artist = Artist::factory()->create(['name' => 'Different canonical name']);
            $album->artists()->attach($artist, ['position' => 1, 'credited_name' => $credit, 'join_phrase' => '']);
        }

        foreach (['release-year', 'artist'] as $sort) {
            $path = self::API.'?query=Set&limit=2&sort='.$sort;
            $this->getJson($path)->assertOk()->assertJsonPath('meta.total', 4)
                ->assertJsonPath('data.*.id', [$beta->musicbrainz_id, $gamma->musicbrainz_id]);
            $this->getJson($path.'&offset=2')->assertOk()
                ->assertJsonPath('data.*.id', [$alpha->musicbrainz_id, $delta->musicbrainz_id]);
        }
        $this->getJson(self::API.'?sort=unknown')->assertUnprocessable();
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

    public function test_misspelled_title_and_artist_are_searchable(): void
    {
        $album = Album::factory()->create(['title' => 'Around the Fur']);
        $artist = Artist::factory()->create(['name' => 'Deftones']);
        $album->artists()->attach($artist->id, ['position' => 0, 'credited_name' => 'Deftones', 'join_phrase' => '']);
        Album::factory()->create(['title' => 'Unknown Pleasures']);

        foreach (['deftons', 'around the fr'] as $term) {
            $this->getJson(self::API.'?'.http_build_query(['query' => $term]))
                ->assertOk()->assertJsonPath('data.0.id', $album->musicbrainz_id);
        }
        Http::assertNothingSent();
    }

    public function test_exact_title_ranks_above_partial_and_artist_matches(): void
    {
        Album::factory()->create(['title' => 'Radiohead Live']);
        $artistAlbum = Album::factory()->create(['title' => 'A Different Album']);
        $artist = Artist::factory()->create(['name' => 'Radiohead']);
        $artistAlbum->artists()->attach($artist->id, ['position' => 0, 'credited_name' => 'Radiohead', 'join_phrase' => '']);
        $exact = Album::factory()->create(['title' => 'Radiohead']);

        $this->getJson(self::API.'?query=radiohead&limit=1')
            ->assertOk()->assertJsonPath('meta.total', 3)->assertJsonPath('data.0.id', $exact->musicbrainz_id);
        $this->getJson(self::API.'?query=radiohead&limit=1&offset=1')
            ->assertOk()->assertJsonPath('data.0.id', $artistAlbum->musicbrainz_id);
        Http::assertNothingSent();
    }

    public function test_multiple_matching_credits_do_not_duplicate_an_album(): void
    {
        $album = Album::factory()->create(['title' => 'Record']);
        foreach ([0, 1] as $position) {
            $artist = Artist::factory()->create(['name' => 'Match Artist']);
            $album->artists()->attach($artist->id, ['position' => $position, 'credited_name' => 'Match Artist', 'join_phrase' => '']);
        }
        $this->getJson(self::API.'?query=Match%20Artist')
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $album->musicbrainz_id);
        Http::assertNothingSent();
    }

    public function test_escape_character_and_wildcards_remain_literal(): void
    {
        $exact = Album::factory()->create(['title' => '100!%_Real']);
        Album::factory()->create(['title' => '100XXReal']);
        $this->getJson(self::API.'?'.http_build_query(['query' => '100!%_Real']))
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.id', $exact->musicbrainz_id);
        Http::assertNothingSent();
    }

    public function test_combined_artist_and_title_search_works_in_either_order(): void
    {
        $artist = Artist::factory()->create(['name' => 'Radiohead']);
        $album = Album::factory()->create(['title' => 'In Rainbows']);
        $album->artists()->attach($artist->id, ['position' => 0, 'credited_name' => 'Radiohead', 'join_phrase' => '']);
        $other = Album::factory()->create(['title' => 'Kid A']);
        $other->artists()->attach($artist->id, ['position' => 0, 'credited_name' => 'Radiohead', 'join_phrase' => '']);
        Album::factory()->create(['title' => 'In Rainbows']);

        foreach (['Radiohead In Rainbows', 'In Rainbows Radiohead'] as $term) {
            $this->getJson(self::API.'?'.http_build_query(['query' => $term, 'limit' => 1]))
                ->assertOk()->assertJsonPath('data.0.id', $album->musicbrainz_id);
        }
        Http::assertNothingSent();
    }

    public function test_combined_search_matches_credited_artist_and_deduplicates_results(): void
    {
        $artist = Artist::factory()->create(['name' => 'Canonical Name']);
        $album = Album::factory()->create(['title' => 'Blue Record']);
        $album->artists()->attach($artist->id, ['position' => 0, 'credited_name' => 'Alias', 'join_phrase' => '']);
        $this->getJson(self::API.'?'.http_build_query(['query' => 'Alias Blue Record']))
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $album->musicbrainz_id);
        Http::assertNothingSent();
    }

    public function test_trigram_indexes_are_installed(): void
    {
        $indexes = DB::table('pg_indexes')->where('schemaname', 'public')
            ->whereIn('indexname', ['albums_title_trgm_idx', 'artists_name_trgm_idx', 'album_artists_credit_trgm_idx'])
            ->pluck('indexdef', 'indexname');
        $this->assertCount(3, $indexes);
        foreach ($indexes as $definition) {
            $this->assertStringContainsString('gin_trgm_ops', $definition);
        }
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
