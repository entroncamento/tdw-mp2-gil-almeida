<?php

namespace Tests\Feature;

use App\Models\Album;
use App\Models\Artist;
use App\Models\User;
use App\Services\MusicBrainz\MusicBrainzTransport;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

class ArchiveUpstreamTest extends TestCase
{
    use RefreshDatabase;

    private const RECOMMENDATIONS = '/api/v1/archive/recommended-albums?kind=decade&value=2000';

    private const COMMUNITY = '/api/v1/archive/discover-albums?kind=decade&value=2000';

    private const SEARCH = 'https://musicbrainz.org/ws/2/release-group?*';

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    protected function setUp(): void
    {
        parent::setUp();
        $this->signIn(User::factory()->create());
        config(['services.groq.key' => 'fake-key', 'services.musicbrainz.contact' => 'test@example.invalid']);
        Http::preventStrayRequests();
    }

    private function signIn(User $user): void
    {
        $this->app['auth']->guard('sanctum')->forgetUser();
        $this->actingAs($user, 'web');
    }

    private function group(string $title): array
    {
        return ['id' => (string) Str::uuid(), 'title' => $title, 'artist-credit' => [['name' => 'Test artist']], 'first-release-date' => '2005'];
    }

    private function page(array ...$groups): array
    {
        return ['count' => count($groups), 'offset' => 0, 'release-groups' => $groups];
    }

    private function proposals(string ...$titles): array
    {
        $albums = array_map(fn ($title) => ['title' => $title, 'artist' => 'Test artist', 'reason' => 'A match'], $titles);

        return ['choices' => [['message' => ['content' => json_encode(['albums' => $albums], JSON_THROW_ON_ERROR)]]]];
    }

    private function rating(array $group): array
    {
        return ['id' => $group['id'], 'rating' => ['votes-count' => 10, 'value' => 4]];
    }

    private function localAlbum(string $title, string $artistName, ?string $genre = null): Album
    {
        $album = Album::factory()->create(['title' => $title, 'first_release_date' => '2004']);
        $artist = Artist::factory()->create(['name' => $artistName]);
        $album->artists()->attach($artist, ['position' => 1, 'credited_name' => $artistName, 'join_phrase' => '']);
        if ($genre !== null) {
            $id = DB::table('genres')->insertGetId(['name' => $genre]);
            $album->genres()->attach($id, ['vote_count' => 5]);
        }

        return $album;
    }

    public function test_warm_proposals_stay_account_scoped_and_public_lookups_are_reused(): void
    {
        $group = $this->group('Verified album');
        Http::fake([
            'api.groq.com/*' => Http::response($this->proposals($group['title'])),
            self::SEARCH => Http::sequence()->push($this->page($group))->push($this->page()),
        ]);

        foreach (range(1, 2) as $attempt) {
            $this->postJson(self::RECOMMENDATIONS)->assertOk()
                ->assertJsonPath('data.status', 'complete')->assertJsonPath('data.target', 6)
                ->assertJsonCount(1, 'data.albums')->assertJsonPath('data.albums.0.mbid', $group['id']);
        }
        Http::assertSentCount(3);

        $this->signIn(User::factory()->create());
        $this->postJson(self::RECOMMENDATIONS)->assertOk()->assertJsonCount(1, 'data.albums');
        Http::assertSentCount(4); // A new Groq proposal, with both MusicBrainz lookups still warm.
    }

    public function test_groq_failure_preserves_local_and_remote_fallbacks(): void
    {
        $local = $this->localAlbum('Local album', 'Local artist');
        $remote = $this->group('Remote album');
        Http::fake([
            'api.groq.com/*' => Http::response([], 429, ['Retry-After' => '33']),
            self::SEARCH => Http::response($this->page($remote)),
        ]);

        $this->postJson(self::RECOMMENDATIONS)->assertOk()->assertHeader('Retry-After', '33')
            ->assertJsonPath('data.status', 'partial')->assertJsonPath('data.reason', 'upstream_unavailable')
            ->assertJsonPath('data.source', 'catalogue')->assertJsonPath('data.albums.0.mbid', $local->musicbrainz_id)
            ->assertJsonPath('data.albums.1.mbid', $remote['id']);
        Http::assertSentCount(2);
    }

    public function test_musicbrainz_failure_keeps_verified_and_local_albums_and_stops_cold_calls(): void
    {
        config(['musicbrainz_transport.enabled' => true, 'musicbrainz_transport.interval_ms' => 0]);
        $local = $this->localAlbum('Local album', 'Local artist');
        $verified = $this->group('Verified album');
        Http::fake([
            'api.groq.com/*' => Http::response($this->proposals($verified['title'], 'Unavailable', 'Must not fetch')),
            self::SEARCH => Http::sequence()->push($this->page($verified))->push([], 503, ['Retry-After' => '60']),
        ]);

        $this->postJson(self::RECOMMENDATIONS)->assertOk()->assertHeader('Retry-After', '60')
            ->assertJsonPath('data.status', 'partial')->assertJsonPath('data.reason', 'upstream_unavailable')
            ->assertJsonPath('data.source', 'mixed')->assertJsonPath('data.albums.0.mbid', $verified['id'])
            ->assertJsonPath('data.albums.1.mbid', $local->musicbrainz_id);
        Http::assertSentCount(3);
    }

    public function test_cold_community_lookup_declines_a_transport_wait_outside_its_budget(): void
    {
        config(['archive.upstream_deadline_seconds' => 0.1, 'musicbrainz_transport.enabled' => true]);
        Cache::store('database')->put(MusicBrainzTransport::NEXT_KEY, microtime(true) + 2, 5);
        Http::fake();

        $started = hrtime(true);
        $this->getJson(self::COMMUNITY)->assertServiceUnavailable()->assertHeader('Retry-After', '2')
            ->assertJsonPath('data.status', 'partial')->assertJsonPath('data.reason', 'deadline_exceeded')
            ->assertJsonCount(0, 'data.albums');
        $this->assertLessThan(1, (hrtime(true) - $started) / 1e9);
        Http::assertNothingSent();
    }

    public function test_recommendations_use_local_and_warm_results_when_groq_uses_the_budget(): void
    {
        config(['archive.upstream_deadline_seconds' => 0.5]);
        $local = $this->localAlbum('Local album', 'Local artist');
        $warm = $this->group('Cached album');
        $key = 'archive:album-verification:v1:'.hash('sha256', json_encode([$warm['title'], 'Test artist', 2000]));
        Cache::put($key, [$warm], 60);
        Http::fake([
            'api.groq.com/*' => function (Request $request, array $options) use ($warm) {
                $this->assertGreaterThan(0, $options['timeout']);
                $this->assertLessThanOrEqual(0.5, $options['timeout']);
                $this->assertFalse($options['allow_redirects']);
                usleep(550000);

                return Http::response($this->proposals('Must not fetch', $warm['title']));
            },
        ]);

        $this->postJson(self::RECOMMENDATIONS)->assertOk()
            ->assertJsonPath('data.status', 'partial')->assertJsonPath('data.reason', 'deadline_exceeded')
            ->assertJsonPath('data.albums.0.mbid', $warm['id'])
            ->assertJsonPath('data.albums.1.mbid', $local->musicbrainz_id);
        Http::assertSentCount(1);
    }

    public function test_retry_wait_that_exceeds_the_deadline_keeps_the_upstream_hint(): void
    {
        config(['archive.upstream_deadline_seconds' => 0.5, 'musicbrainz_transport.enabled' => true]);
        Http::fake([self::SEARCH => Http::response([], 503, ['Retry-After' => '2'])]);

        $started = hrtime(true);
        $this->getJson(self::COMMUNITY)->assertServiceUnavailable()->assertHeader('Retry-After', '2')
            ->assertJsonPath('data.status', 'partial');
        $this->assertLessThan(1, (hrtime(true) - $started) / 1e9);
        Http::assertSentCount(1);
    }

    public function test_community_deadline_retains_ranked_albums_and_warm_entries_complete_the_next_request(): void
    {
        $first = $this->group('First');
        $second = $this->group('Second');
        config(['archive.upstream_deadline_seconds' => 0.5]);
        Http::fake([
            self::SEARCH => Http::response($this->page($first, $second)),
            '*/release-group/'.$first['id'].'?*' => function (Request $request, array $options) use ($first) {
                $this->assertGreaterThan(0, $options['timeout']);
                $this->assertLessThanOrEqual(0.5, $options['timeout']);
                $this->assertLessThanOrEqual(0.5, $options['connect_timeout']);
                $this->assertFalse($options['allow_redirects']);
                usleep(550000); // A fake can overrun its configured HTTP timeout.

                return Http::response($this->rating($first));
            },
            '*/release-group/'.$second['id'].'?*' => Http::response($this->rating($second)),
        ]);

        $this->getJson(self::COMMUNITY)->assertOk()->assertJsonPath('data.status', 'partial')
            ->assertJsonPath('data.reason', 'deadline_exceeded')->assertJsonCount(1, 'data.albums')
            ->assertJsonPath('data.albums.0.mbid', $first['id']);
        Http::assertSentCount(2);

        config(['archive.upstream_deadline_seconds' => 15]);
        $this->getJson(self::COMMUNITY)->assertOk()->assertJsonPath('data.status', 'complete')->assertJsonCount(2, 'data.albums');
        $this->getJson(self::COMMUNITY)->assertOk()->assertJsonPath('data.status', 'complete')->assertJsonCount(2, 'data.albums');
        Http::assertSentCount(3);
    }

    public function test_contended_community_cache_key_does_not_repeat_the_fetch(): void
    {
        config(['cache.default' => 'database']);
        Http::fake();
        $key = 'archive:community-chart:v1:'.hash('sha256', 'decade|2000').':groups';
        $lock = Cache::lock($key.':refresh', 60);
        $this->assertTrue($lock->get());
        try {
            $this->getJson(self::COMMUNITY)->assertServiceUnavailable()->assertHeader('Retry-After', '2')
                ->assertJsonPath('data.reason', 'upstream_unavailable');
            Http::assertNothingSent();
        } finally {
            $lock->release();
        }
    }

    public function test_personalized_selection_fills_six_slots_with_distinct_artists_before_repeating_radiohead(): void
    {
        $titles = ['Kid A', 'Amnesiac', 'In Rainbows', 'First', 'Second', 'Third', 'Fourth', 'Fifth'];
        $proposals = [];
        $groups = [];
        foreach ($titles as $index => $title) {
            $artist = $index < 3 ? 'Radiohead' : 'Artist '.$index;
            $proposals[] = ['title' => $title, 'artist' => $artist, 'reason' => 'A match'];
            $groups[$title] = array_replace($this->group($title), ['artist-credit' => [['name' => $artist]]]);
        }
        Http::fake([
            'api.groq.com/*' => Http::response(['choices' => [['message' => ['content' => json_encode(['albums' => $proposals])]]]]),
            self::SEARCH => function (Request $request) use ($groups) {
                parse_str(parse_url($request->url(), PHP_URL_QUERY), $params);
                preg_match('/releasegroup:"([^"]+)"/', $params['query'], $match);

                return Http::response($this->page($groups[$match[1]]));
            },
        ]);

        $this->postJson(self::RECOMMENDATIONS)->assertOk()->assertJsonPath('data.status', 'complete')
            ->assertJsonPath('data.target', 6)->assertJsonPath('data.source', 'groq')
            ->assertJsonPath('data.albums.*.title', ['Kid A', 'First', 'Second', 'Third', 'Fourth', 'Fifth']);
        Http::assertSentCount(9);
    }

    public function test_recent_kid_a_is_demoted_in_a_different_category_for_the_same_account_only(): void
    {
        Http::fake();
        $kidA = $this->localAlbum('Kid A', 'Radiohead', 'art rock');
        for ($i = 1; $i <= 6; $i++) {
            $this->localAlbum('Alternative '.$i, 'Artist '.$i);
        }

        // Even a personalized query parameter cannot activate Groq on a GET.
        $this->getJson('/api/v1/archive/recommended-albums?kind=genre&value=art%20rock&mode=personalized')
            ->assertOk()->assertJsonPath('data.status', 'complete')->assertJsonCount(1, 'data.albums')
            ->assertJsonPath('data.albums.0.mbid', $kidA->musicbrainz_id);
        $this->getJson(self::RECOMMENDATIONS)->assertOk()->assertJsonCount(6, 'data.albums')
            ->assertJsonMissing(['mbid' => $kidA->musicbrainz_id]);

        $this->signIn(User::factory()->create());
        $this->getJson(self::RECOMMENDATIONS)->assertOk()->assertJsonPath('data.albums.0.mbid', $kidA->musicbrainz_id);
        Http::assertNothingSent();
    }

    public function test_genre_evidence_excludes_conflicts_and_distinguishes_confirmed_from_unknown(): void
    {
        $wrong = $this->group('Wrong genre') + ['genres' => [['name' => 'jazz', 'count' => 5]]];
        $unknown = $this->group('Unknown genre');
        $confirmed = $this->group('Confirmed') + ['tags' => [['name' => 'art rock', 'count' => 3]]];
        $wrongType = $this->group('Live set') + ['secondary-types' => ['Live'], 'genres' => [['name' => 'art rock']]];
        $wrongCredit = array_replace($this->group('Wrong credit'), ['artist-credit' => [['name' => 'A different artist']]]);
        $this->localAlbum('Unrelated local album', 'Local artist', 'jazz');
        Http::fake([
            'api.groq.com/*' => Http::response($this->proposals($wrong['title'], $unknown['title'], $wrongCredit['title'])),
            self::SEARCH => Http::sequence()->push($this->page($wrong))->push($this->page($unknown))->push($this->page($wrongCredit))
                ->push($this->page($wrongType, $confirmed)),
            '*/release-group/'.$unknown['id'].'?*' => Http::response(['id' => $unknown['id'], 'genres' => []]),
        ]);

        $this->postJson('/api/v1/archive/recommended-albums', ['kind' => 'genre', 'value' => 'Art Rock'])
            ->assertOk()->assertJsonPath('data.status', 'complete')->assertJsonCount(2, 'data.albums')
            ->assertJsonPath('data.albums.0.mbid', $confirmed['id'])->assertJsonPath('data.albums.0.genre_match', 'confirmed')
            ->assertJsonPath('data.albums.1.mbid', $unknown['id'])->assertJsonPath('data.albums.1.genre_match', 'unknown');
    }

    public function test_groq_context_contains_only_the_category_and_favorite_titles_and_artists(): void
    {
        $favorite = $this->localAlbum('A favorite', 'My artist');
        $user = User::factory()->create();
        $user->albumRatings()->create(['album_id' => $favorite->id, 'score' => 9]);
        $this->signIn($user);
        $outside = array_replace($this->group('Outside decade'), ['first-release-date' => '1999']);
        Http::fake([
            'api.groq.com/*' => Http::response($this->proposals($outside['title'])),
            self::SEARCH => Http::sequence()->push($this->page($outside))->push($this->page()),
        ]);

        $this->postJson(self::RECOMMENDATIONS)->assertOk()->assertJsonPath('data.status', 'complete')->assertJsonCount(0, 'data.albums');
        Http::assertSent(fn (Request $request) => str_contains($request->url(), 'api.groq.com')
            && json_decode($request['messages'][1]['content'], true) === [
                'kind' => 'decade', 'value' => '2000', 'favorites' => [['title' => 'A favorite', 'artist' => 'My artist']],
            ]);
    }

    public function test_repeated_artists_fill_remaining_slots_after_distinct_artists_and_library_exclusions(): void
    {
        Http::fake();
        $user = User::factory()->create();
        $this->signIn($user);
        $this->localAlbum('Kid A', 'Radiohead');
        $this->localAlbum('Amnesiac', 'Radiohead');
        $this->localAlbum('Other', 'Other artist');
        $this->localAlbum('Live cut', 'Another artist')->update(['secondary_types' => ['Live']]);
        $user->listeningEvents()->create(['album_id' => $this->localAlbum('Heard', 'Artist A')->id, 'listened_at' => now()]);
        $user->albumRatings()->create(['album_id' => $this->localAlbum('Rated', 'Artist B')->id, 'score' => 8]);
        $user->wishlistEntries()->create(['album_id' => $this->localAlbum('Saved', 'Artist C')->id]);

        $this->getJson(self::RECOMMENDATIONS)->assertOk()->assertJsonPath('data.status', 'complete')
            ->assertJsonPath('data.albums.*.title', ['Kid A', 'Other', 'Amnesiac']);
        Http::assertNothingSent();
    }
}
