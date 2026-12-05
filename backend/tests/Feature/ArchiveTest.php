<?php

namespace Tests\Feature;

use App\Models\Album;
use App\Models\Artist;
use App\Models\Recording;
use App\Models\Release;
use App\Models\ReleaseMedium;
use App\Models\Track;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class ArchiveTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/archive';

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    private function asAccount(User $user): self
    {
        // Feature tests reuse the application; reset Sanctum's memoized user.
        $this->app['auth']->guard('sanctum')->forgetUser();
        $this->actingAs($user->fresh(), 'web');
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.id', $user->id);

        return $this;
    }

    private function listen(User $user, Album $album, string $date = '2026-11-15T12:00:00Z'): int
    {
        return $user->listeningEvents()->create(['album_id' => $album->id, 'listened_at' => $date])->id;
    }

    private function connect(User $a, User $b, bool $accepted = true): int
    {
        return DB::table('friendships')->insertGetId(['low_user_id' => min($a->id, $b->id), 'high_user_id' => max($a->id, $b->id), 'requested_by' => $a->id, 'accepted_at' => $accepted ? now() : null, 'created_at' => now(), 'updated_at' => now()]);
    }

    private function credit(Album $album, Artist $artist, int $position = 1): void
    {
        DB::table('album_artists')->insert(['album_id' => $album->id, 'artist_id' => $artist->id, 'position' => $position, 'credited_name' => $artist->name, 'join_phrase' => '']);
    }

    public function test_archive_requires_authentication_and_account_precondition(): void
    {
        foreach (['artists', 'diary', 'club', 'collection', 'editions', 'dna'] as $path) {
            $this->getJson(self::API.'/'.$path)->assertUnauthorized();
        }
        $user = User::factory()->create();
        $this->asAccount($user)->getJson(self::API.'/dna', ['X-Rotation-Account' => '999999'])->assertStatus(409);
    }

    public function test_artist_archive_is_chronological_and_owner_scoped(): void
    {
        Http::fake();
        [$user, $other] = User::factory()->count(2)->create()->all();
        $artist = Artist::factory()->create(['name' => 'Test artist']);
        $old = Album::factory()->create(['first_release_date' => '2000']);
        $new = Album::factory()->create(['first_release_date' => '2010']);
        $live = Album::factory()->create(['secondary_types' => ['Live']]);
        foreach ([$old, $new, $live] as $album) {
            $this->credit($album, $artist);
        }
        $this->credit($old, $artist, 2);
        $this->listen($user, $old);
        $this->listen($other, $new);
        $user->albumRatings()->create(['album_id' => $old->id, 'score' => 9]);
        $this->asAccount($user)->getJson(self::API.'/artists?q=Test')->assertOk()->assertJsonPath('data.items.0.count', 3);
        $path = self::API.'/artists/'.$artist->musicbrainz_id;
        $this->getJson($path)->assertOk()->assertJsonPath('data.catalogue_total', 2)->assertJsonPath('data.heard', 1)->assertJsonPath('data.records.items.0.album.mbid', $old->musicbrainz_id)->assertJsonPath('data.records.items.0.rating', 9)->assertJsonPath('data.records.items.1.listens', 0);
        $this->getJson($path.'?status=unheard')->assertJsonCount(1, 'data.records.items')->assertJsonPath('data.records.items.0.album.mbid', $new->musicbrainz_id);
        $this->getJson($path.'?scope=all')->assertJsonPath('data.catalogue_total', 3);
        Http::assertNothingSent();
    }

    public function test_diary_counts_repeat_listens_and_filters_utc_days(): void
    {
        [$user, $other] = User::factory()->count(2)->create()->all();
        $album = Album::factory()->create();
        $this->listen($user, $album);
        $this->listen($user, $album, '2026-11-16T00:15:00Z');
        $this->listen($user, $album, '2026-10-31T23:59:59Z');
        $this->listen($other, $album);
        $this->asAccount($user)->getJson(self::API.'/diary?month=2026-11&day=2026-11-15')->assertOk()->assertJsonPath('data.listens', 2)->assertJsonPath('data.unique_albums', 1)->assertJsonPath('data.records.total', 1)->assertJsonCount(2, 'data.days');
        $this->getJson(self::API.'/diary?month=2026-13')->assertUnprocessable();
    }

    public function test_artist_listening_counts_events_and_distinct_release_groups_for_the_owner(): void
    {
        [$user, $other] = User::factory()->count(2)->create()->all();
        $artist = Artist::factory()->create();
        $collaborator = Artist::factory()->create();
        [$first, $second, $outside] = Album::factory()->count(3)->create()->all();
        $this->credit($first, $artist);
        $this->credit($first, $artist, 2);
        $this->credit($first, $collaborator, 3);
        $this->credit($second, $artist);
        $this->listen($user, $first);
        $this->listen($user, $first);
        $this->listen($user, $second);
        $this->listen($user, $outside);
        $this->listen($other, $second);
        $path = self::API.'/artists/'.$artist->musicbrainz_id.'/listening?'.http_build_query([
            'albums' => [$first->musicbrainz_id, $outside->musicbrainz_id],
        ]);

        $this->getJson($path)->assertUnauthorized();
        $this->asAccount($user)->getJson($path)->assertOk()
            ->assertJsonPath('data.listens', 3)->assertJsonPath('data.albums', 2)
            ->assertJsonPath('data.heard', [$first->musicbrainz_id])->assertJsonPath('data.track_listening.plays', 0);
        $this->getJson(self::API.'/artists/'.$collaborator->musicbrainz_id.'/listening')->assertOk()
            ->assertJsonPath('data.listens', 2)->assertJsonPath('data.albums', 1)->assertJsonPath('data.heard', []);
        $this->asAccount($other)->getJson($path)->assertOk()
            ->assertJsonPath('data.listens', 1)->assertJsonPath('data.albums', 1)->assertJsonPath('data.heard', []);
        $this->getJson(self::API.'/artists/'.Artist::factory()->create()->musicbrainz_id.'/listening')->assertOk()
            ->assertJsonPath('data.listens', 0)->assertJsonPath('data.albums', 0)->assertJsonPath('data.heard', []);
    }

    public function test_artist_scrobbles_use_unambiguous_recordings_and_release_groups(): void
    {
        [$user, $other] = User::factory()->count(2)->create()->all();
        $artist = Artist::factory()->create(['name' => 'Sweet Trip']);
        $first = Album::factory()->create(['title' => 'First album']);
        $second = Album::factory()->create(['title' => 'Second album']);
        $this->credit($first, $artist);
        $this->credit($second, $artist);
        $recording = Recording::factory()->create(['title' => 'The Track']);
        foreach ([$first, $first, $second] as $album) {
            $release = Release::factory()->create(['album_id' => $album->id, 'title' => $album->title]);
            $medium = ReleaseMedium::factory()->create(['release_id' => $release->id]);
            Track::factory()->create(['medium_id' => $medium->id, 'recording_id' => $recording->id, 'title' => 'The Track']);
            if ($album === $second) {
                Track::factory()->create(['medium_id' => $medium->id, 'position' => 2, 'title' => 'Ambiguous']);
                Track::factory()->create(['medium_id' => $medium->id, 'position' => 3, 'title' => 'Ambiguous']);
            }
        }
        $import = self::API.'/studio/scrobbles';
        $play = ['artist' => 'SWEET TRIP', 'album' => 'First album', 'track' => 'The Track', 'uts' => 1700000000];
        $this->asAccount($other)->postJson($import, ['records' => [$play]])->assertOk();
        $sample = [
            $play,
            array_replace($play, ['uts' => 1700000001]),
            array_replace($play, ['album' => 'Second album', 'uts' => 1700000002]),
            array_replace($play, ['album' => 'Second album', 'track' => 'Ambiguous', 'uts' => 1700000003]),
            array_replace($play, ['album' => null, 'uts' => 1700000004]),
        ];
        $this->asAccount($user)->getJson($import)->assertOk()->assertJsonPath('data.count', 0);
        $this->postJson($import, ['records' => $sample])->assertOk()->assertJsonPath('data.imported', 5);
        $this->postJson($import, ['records' => $sample])->assertOk()->assertJsonPath('data.imported', 0)->assertJsonPath('data.skipped', 5);
        $this->getJson($import)->assertOk()->assertJsonPath('data.count', 5);
        $this->listen($user, $first);
        $path = self::API.'/artists/'.$artist->musicbrainz_id.'/listening?'.http_build_query(['albums' => [$second->musicbrainz_id]]);
        $this->getJson($path)->assertOk()->assertExactJson(['data' => [
            'listens' => 1, 'albums' => 1, 'heard' => [],
            'track_listening' => [
                'plays' => 5, 'matched_plays' => 3, 'tracks' => 1, 'albums' => 2, 'heard' => [$second->musicbrainz_id],
            ],
        ]]);
        $this->getJson(self::API.'/artists/'.$artist->musicbrainz_id.'/listening/history')->assertOk()
            ->assertJsonPath('data.track_listening.plays', 5)->assertJsonPath('data.track_listening.tracks', 1);
        Artist::factory()->create(['name' => 'SWEET TRIP']);
        $this->getJson($path)->assertOk()->assertJsonPath('data.track_listening.plays', 0);
    }

    public function test_artist_listening_history_filters_all_sections_and_keeps_listen_units_separate(): void
    {
        $this->travelTo(now('UTC')->setDate(2026, 3, 15)->setTime(12, 0));
        [$user, $other] = User::factory()->count(2)->create()->all();
        $artist = Artist::factory()->create(['name' => 'History artist']);
        $first = Album::factory()->create(['title' => 'First album']);
        $second = Album::factory()->create(['title' => 'Second album']);
        foreach ([$first, $second] as $album) {
            $this->credit($album, $artist);
            $release = Release::factory()->create(['album_id' => $album->id, 'title' => $album->title]);
            $medium = ReleaseMedium::factory()->create(['release_id' => $release->id]);
            Track::factory()->create(['medium_id' => $medium->id, 'title' => 'Featured track']);
        }
        $this->listen($user, $first, '2026-03-01T10:00:00Z');
        $this->listen($user, $first, '2026-03-01T11:00:00Z');
        $this->listen($user, $second, '2026-01-01T10:00:00Z');
        $path = self::API.'/artists/'.$artist->musicbrainz_id.'/listening';
        $this->getJson($path.'/history')->assertUnauthorized();
        $this->asAccount($user)->getJson($path.'/history')->assertOk()
            ->assertJsonPath('data.listens', 3)->assertJsonPath('data.albums', 2)
            ->assertJsonPath('data.track_listening.plays', 0);

        $play = ['artist' => $artist->name, 'album' => $first->title, 'track' => 'Featured track', 'uts' => strtotime('2026-03-01T09:00:00Z')];
        $this->postJson(self::API.'/studio/scrobbles', ['records' => [
            $play,
            array_replace($play, ['uts' => $play['uts'] + 120]),
            array_replace($play, ['album' => $second->title, 'uts' => strtotime('2026-01-01T10:00:00Z')]),
            array_replace($play, ['album' => 'Unmatched album', 'track' => 'Unmatched track', 'uts' => $play['uts'] + 300]),
        ]])->assertOk();

        $summary = $this->getJson($path)->assertOk()->json('data');
        $all = $this->getJson($path.'/history?period=all')->assertOk()
            ->assertJsonPath('data.bucket', 'month')->assertJsonPath('data.album_rows.0.mbid', $first->musicbrainz_id)
            ->assertJsonPath('data.album_rows.0.count', 2)->assertJsonPath('data.track_listening.track_rows.0.count', 2)
            ->assertJsonPath('data.track_listening.album_rows.0.mbid', $first->musicbrainz_id)
            ->assertJsonPath('data.album_trend.0.date', '2026-01-01')
            ->assertJsonPath('data.track_listening.trend.1.count', 3)->json('data');
        $this->assertSame($summary['listens'], $all['listens']);
        $this->assertSame($summary['albums'], $all['albums']);
        foreach (['plays', 'matched_plays', 'tracks', 'albums'] as $metric) {
            $this->assertSame($summary['track_listening'][$metric], $all['track_listening'][$metric]);
        }

        $this->getJson($path.'/history?period=30d')->assertOk()
            ->assertJsonPath('data.bucket', 'day')->assertJsonPath('data.from', '2026-02-14')
            ->assertJsonPath('data.listens', 2)->assertJsonPath('data.albums', 1)->assertJsonCount(1, 'data.album_rows')
            ->assertJsonPath('data.album_trend.0.date', '2026-03-01')->assertJsonPath('data.album_trend.0.count', 2)
            ->assertJsonPath('data.track_listening.plays', 3)->assertJsonPath('data.track_listening.matched_plays', 2)
            ->assertJsonPath('data.track_listening.tracks', 1)->assertJsonPath('data.track_listening.albums', 1)
            ->assertJsonPath('data.track_listening.trend.0.date', '2026-03-01')
            ->assertJsonPath('data.track_listening.trend.0.count', 3)->assertJsonCount(2, 'data.track_listening.album_rows')
            ->assertJsonPath('data.track_listening.album_rows.1.title', 'Unmatched album')
            ->assertJsonPath('data.track_listening.album_rows.1.mbid', null);
        $this->getJson($path.'/history?period=invalid')->assertUnprocessable();
        $this->asAccount($other)->getJson($path.'/history')->assertOk()
            ->assertJsonPath('data.listens', 0)->assertJsonPath('data.album_trend', [])
            ->assertJsonPath('data.track_listening.plays', 0)->assertJsonPath('data.track_listening.track_rows', []);
    }

    public function test_notes_are_private_and_owner_scoped(): void
    {
        [$owner, $other] = User::factory()->count(2)->create()->all();
        $event = $this->listen($owner, Album::factory()->create());
        $this->asAccount($other)->patchJson(self::API.'/diary/'.$event, ['notes' => 'Intrusion'])->assertNotFound();
        $this->asAccount($owner)->patchJson(self::API.'/diary/'.$event, ['notes' => 'Personal note'])->assertOk();
        $this->getJson(self::API.'/diary?month=2026-11')->assertJsonPath('data.records.items.0.notes', 'Personal note');
        $this->patchJson(self::API.'/diary/'.$event, ['notes' => str_repeat('a', 2001)])->assertUnprocessable();
        $this->patchJson(self::API.'/diary/'.$event, ['notes' => null])->assertOk()->assertJsonPath('data.notes', null);
    }

    public function test_club_sharing_is_opt_in_accepted_and_revocable(): void
    {
        [$viewer, $friend, $pending, $outsider] = User::factory()->count(4)->create()->all();
        $connection = $this->connect($viewer, $friend);
        $this->connect($viewer, $pending, false);
        $album = Album::factory()->create();
        foreach ([$viewer, $friend, $pending, $outsider] as $user) {
            $this->listen($user, $album);
            $user->albumRatings()->create(['album_id' => $album->id, 'score' => 9]);
        }
        DB::table('listening_events')->where('user_id', $friend->id)->update(['notes' => 'SECRET']);
        $this->asAccount($viewer)->getJson(self::API.'/club')->assertOk()->assertJsonPath('data.sharing.listening', false)->assertJsonCount(0, 'data.feed.items')->assertJsonCount(0, 'data.affinity');
        foreach ([$friend, $pending, $outsider] as $user) {
            $this->asAccount($user)->putJson(self::API.'/sharing', ['listening' => true, 'ratings' => true])->assertOk();
            $this->assertDatabaseHas('users', ['id' => $user->id, 'share_listening' => true, 'share_ratings' => true]);
        }
        $this->asAccount($viewer)->getJson(self::API.'/club')->assertOk()->assertJsonCount(1, 'data.feed.items')->assertJsonPath('data.feed.items.0.friend', $friend->name)->assertJsonMissingPath('data.feed.items.0.notes')->assertJsonPath('data.affinity.0.shared', 1)->assertJsonCount(1, 'data.affinity');
        $this->asAccount($friend)->putJson(self::API.'/sharing', ['listening' => false, 'ratings' => false])->assertOk();
        $this->assertDatabaseHas('users', ['id' => $friend->id, 'share_listening' => false, 'share_ratings' => false]);
        $this->asAccount($viewer)->getJson(self::API.'/club')->assertJsonCount(0, 'data.feed.items')->assertJsonCount(0, 'data.affinity');
        DB::table('users')->where('id', $friend->id)->update(['share_listening' => true]);
        DB::table('friendships')->where('id', $connection)->delete();
        $this->getJson(self::API.'/club')->assertJsonCount(0, 'data.feed.items');
    }

    public function test_collection_metadata_is_per_copy_and_filters_by_decade(): void
    {
        [$owner, $other] = User::factory()->count(2)->create()->all();
        $album = Album::factory()->create(['first_release_date' => '1997']);
        $release = Release::factory()->create(['album_id' => $album->id]);
        $first = $owner->collectionItems()->create(['release_id' => $release->id]);
        $second = $owner->collectionItems()->create(['release_id' => $release->id]);
        $other->collectionItems()->create(['release_id' => $release->id]);
        $this->asAccount($other)->patchJson(self::API.'/collection/'.$first->id, ['condition' => 'NM', 'colour' => 'red'])->assertNotFound();
        $this->asAccount($owner)->patchJson(self::API.'/collection/'.$first->id, ['condition' => 'NM', 'colour' => 'red'])->assertOk();
        $this->patchJson(self::API.'/collection/'.$second->id, ['condition' => 'invalid', 'colour' => 'blue'])->assertUnprocessable();
        $this->getJson(self::API.'/collection?order=colour&decade=1990')->assertOk()->assertJsonPath('data.copies', 2)->assertJsonPath('data.unique_editions', 1)->assertJsonPath('data.records.items.0.id', $first->id)->assertJsonPath('data.records.items.0.condition', 'NM')->assertJsonPath('data.records.items.1.condition', null);
        $this->getJson(self::API.'/collection?decade=2000')->assertJsonPath('data.records.total', 0);
    }

    public function test_edition_wishlist_is_idempotent_and_private(): void
    {
        Http::fake();
        [$owner, $other] = User::factory()->count(2)->create()->all();
        $release = Release::factory()->create(['title' => 'Specific edition']);
        $path = self::API.'/editions/'.$release->musicbrainz_id;
        $this->asAccount($owner)->putJson($path)->assertOk();
        $this->putJson($path)->assertOk();
        $this->assertDatabaseCount('edition_wishlist_entries', 1);
        $this->getJson(self::API.'/editions?saved=1')->assertJsonPath('data.items.0.edition.mbid', $release->musicbrainz_id)->assertJsonPath('data.items.0.saved', true);
        $this->asAccount($other)->getJson(self::API.'/editions?saved=1')->assertJsonCount(0, 'data.items');
        $this->deleteJson($path)->assertOk();
        $this->assertDatabaseCount('edition_wishlist_entries', 1);
        $this->asAccount($owner)->deleteJson($path)->assertOk();
        $this->assertDatabaseCount('edition_wishlist_entries', 0);
        Http::assertNothingSent();
    }

    public function test_dna_counts_events_without_duplicate_credits_and_has_empty_months(): void
    {
        [$owner, $other] = User::factory()->count(2)->create()->all();
        $album = Album::factory()->create();
        $artist = Artist::factory()->create();
        $this->credit($album, $artist);
        $this->credit($album, $artist, 2);
        $this->listen($owner, $album, now('UTC')->toIso8601String());
        $this->listen($owner, $album, now('UTC')->toIso8601String());
        $this->listen($other, $album, now('UTC')->toIso8601String());
        $this->asAccount($owner)->getJson(self::API.'/dna')->assertOk()->assertJsonPath('data.listens', 2)->assertJsonPath('data.albums', 1)->assertJsonPath('data.genre_covered_listens', 0)->assertJsonCount(12, 'data.trend')->assertJsonPath('data.trend.11.count', 2)->assertJsonPath('data.trend.11.top_artist', $artist->name)->assertJsonPath('data.average_rating', null)->assertJsonCount(1, 'data.artists');
    }
}
