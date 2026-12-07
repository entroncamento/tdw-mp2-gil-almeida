<?php

namespace Tests\Feature;

use App\Models\Album;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class SocialLibraryTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/social';

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    private function asAccount(User $user): self
    {
        // Feature tests reuse the application between HTTP requests. Clear
        // Sanctum's memoized identity before changing the simulated web user.
        $this->app['auth']->guard('sanctum')->forgetUser();
        $this->actingAs($user->fresh(), 'web');
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.id', $user->id);

        return $this;
    }

    public function test_backoffice_requires_the_configured_account_for_reads_and_writes(): void
    {
        $url = '/api/v1/admin/users';
        $admin = User::factory()->create();
        $other = User::factory()->create(['username' => 'sleeve_test']);
        $award = ['user_id' => $other->id, 'badge' => 'inner_sleeve'];
        $action = $url.'/'.$other->id.'/inner-sleeve';
        config(['backoffice.user_id' => $admin->id]);

        $this->getJson($url)->assertUnauthorized();
        $this->asAccount($other)->getJson($url)->assertForbidden();
        $this->putJson($action, ['enabled' => true])->assertForbidden();
        $this->assertDatabaseMissing('profile_badges', $award);

        $this->asAccount($admin)->getJson($url.'?q=sleeve_test')->assertOk()
            ->assertJsonPath('data.0.id', $other->id)->assertJsonMissingPath('data.0.email');
        $this->putJson($action, ['enabled' => true])->assertNoContent();
        $this->assertDatabaseHas('profile_badges', $award);
        $this->putJson($action, ['enabled' => false])->assertNoContent();
        $this->assertDatabaseMissing('profile_badges', $award);
    }

    private function connect(User $sender, User $recipient): int
    {
        $code = $this->asAccount($recipient)->putJson(self::API.'/code')->assertOk()->json('data.code');
        $this->asAccount($sender)->postJson(self::API.'/friends', ['code' => $code])->assertOk();
        $id = DB::table('friendships')->first()->id;
        $this->asAccount($recipient)->putJson(self::API.'/friends/'.$id.'/accept')->assertOk();

        return $id;
    }

    private function send(User $sender, int $friend, Album $album): int
    {
        $this->asAccount($sender)->postJson(self::API.'/recommendations', ['friendship_id' => $friend, 'album_mbid' => $album->musicbrainz_id, 'message' => 'Try this album.'])->assertOk();

        return DB::table('recommendations')->first()->id;
    }

    public function test_username_requests_and_read_state_are_scoped_to_the_recipient(): void
    {
        [$sender, $recipient] = User::factory()->count(2)->create(['name' => 'Same display name'])->all();
        $this->getJson(self::API.'/lookup?username=listener')->assertUnauthorized();
        DB::table('users')->where('id', $recipient->id)->update(['username' => 'Listener']);
        $this->asAccount($sender);
        $this->getJson(self::API.'/lookup?username=Listener')->assertOk()
            ->assertExactJson(['data' => ['username' => 'Listener', 'name' => 'Same display name', 'avatar_preset' => null]]);
        $this->getJson(self::API.'/lookup?username=listen')->assertNotFound();
        $this->postJson(self::API.'/friends', ['username' => 'listener'])->assertOk();
        $friend = DB::table('friendships')->first()->id;
        $this->postJson(self::API.'/seen', ['section' => 'friends', 'ids' => [$friend]])->assertOk();
        $this->asAccount($recipient)->getJson(self::API.'/unread')->assertJsonPath('data.unread', true);
        $this->postJson(self::API.'/seen', ['section' => 'friends', 'ids' => [$friend]])->assertJsonPath('data.unread', false);
        $this->getJson(self::API.'/friends')->assertJsonPath('data.items.0.status', 'incoming')
            ->assertJsonPath('data.items.0.seen', true);
        $this->putJson(self::API.'/friends/'.$friend.'/accept')->assertOk();

        $album = Album::factory()->create();
        $rec = $this->send($sender, $friend, $album);
        $this->asAccount($recipient)->getJson(self::API.'/unread')->assertJsonPath('data.unread', true);
        $this->postJson(self::API.'/seen', ['section' => 'recommendations', 'ids' => [$rec]])->assertJsonPath('data.unread', false);
        $this->getJson(self::API.'/recommendations?direction=incoming')->assertJsonPath('data.items.0.status', 'pending');
    }

    public function test_accepted_friend_links_use_canonical_usernames_and_respect_profile_visibility(): void
    {
        $owner = User::factory()->create(['username' => 'Entroncamento', 'public_profile' => true]);
        $friend = User::factory()->create(['username' => 'listener']);
        $byName = '/api/v1/users/entroncamento/profile';
        $byId = '/api/v1/profiles/'.$owner->id.'/album-lists';

        $profile = $this->getJson($byName)->assertOk()
            ->assertJsonPath('data.username', 'Entroncamento')->assertJsonPath('data.id', $owner->id)
            ->assertJsonCount(0, 'data.lists')->json();
        $this->getJson($byId)->assertOk()->assertExactJson($profile);

        $this->asAccount($friend)->postJson(self::API.'/friends', ['username' => 'entroncamento'])->assertOk();
        $request = $this->getJson(self::API.'/friends')->assertJsonMissingPath('data.items.0.username')->json('data.items.0.id');
        $this->asAccount($owner)->putJson(self::API.'/friends/'.$request.'/accept')->assertOk();
        $this->postJson('/api/v1/library/profile-album-lists', [
            'name' => 'Private records', 'albums' => [], 'is_public' => false,
        ])->assertOk();
        DB::table('liner_notes_profiles')->insert(['user_id' => $owner->id, 'tagline' => 'Hidden bio']);
        $this->putJson('/api/v1/library/profile-visibility', ['visible' => false, 'show_bio' => true])->assertOk();

        $this->asAccount($friend)->getJson(self::API.'/friends')->assertOk()
            ->assertJsonPath('data.items.0.username', 'Entroncamento')->assertJsonPath('data.items.0.status', 'accepted');
        $this->getJson($byName)->assertNotFound()->assertExactJson(['data' => null]);
        $this->getJson($byId)->assertNotFound()->assertExactJson(['data' => null]);
    }

    public function test_default_visibility_backfill_only_publishes_profiles_without_a_choice(): void
    {
        $legacy = User::factory()->create(['username' => 'legacy_listener']);
        $private = User::factory()->create(['username' => 'private_listener', 'public_profile' => false, 'public_profile_bio' => true]);
        $public = User::factory()->create(['username' => 'public_listener', 'public_profile' => true, 'public_profile_bio' => true]);

        DB::table('liner_notes_profiles')->insert([
            ['user_id' => $legacy->id, 'tagline' => 'Private legacy bio'],
            ['user_id' => $public->id, 'tagline' => 'Published bio'],
        ]);
        DB::table('profile_album_lists')->insert([
            ['user_id' => $legacy->id, 'name' => 'Private list', 'is_public' => false],
            ['user_id' => $public->id, 'name' => 'Public list', 'is_public' => true],
        ]);

        $legacyUrl = '/api/v1/users/legacy_listener/profile';
        $this->getJson($legacyUrl)->assertNotFound();

        $migration = require database_path('migrations/2026_12_06_130000_publish_profiles_without_visibility_choice.php');
        $migration->up();

        $this->getJson($legacyUrl)->assertOk()->assertJsonPath('data.bio', null)
            ->assertJsonCount(0, 'data.lists')->assertJsonMissingPath('data.history');
        $this->getJson('/api/v1/users/private_listener/profile')->assertNotFound()->assertExactJson(['data' => null]);
        $this->getJson('/api/v1/users/public_listener/profile')->assertOk()
            ->assertJsonPath('data.bio', 'Published bio')->assertJsonPath('data.lists.0.name', 'Public list');
        $this->assertDatabaseHas('users', ['id' => $private->id, 'public_profile' => false, 'public_profile_bio' => true]);
        $this->assertDatabaseHas('profile_album_lists', ['user_id' => $legacy->id, 'name' => 'Private list', 'is_public' => false]);
    }

    public function test_public_profile_shows_ordered_favourites_independently_of_public_lists(): void
    {
        $owner = User::factory()->create(['username' => 'tomasbirra', 'public_profile' => true]);
        $visitor = User::factory()->create();
        $albums = Album::factory()->count(4)->create();
        $featured = [$albums[2], $albums[0], $albums[3], $albums[1]];
        $mbids = array_map(fn (Album $album) => $album->musicbrainz_id, $featured);
        $url = '/api/v1/users/tomasbirra/profile';

        $this->asAccount($owner)->putJson('/api/v1/library/liner-notes', [
            'tagline' => 'Private bio',
            'featured' => $mbids,
        ])->assertOk();
        $this->asAccount($visitor)->getJson($url)->assertOk()
            ->assertJsonCount(0, 'data.lists')->assertJsonPath('data.bio', null)
            ->assertJsonMissingPath('data.rotation')->assertJsonMissingPath('data.favourites.0.note')
            ->assertJsonPath('data.favourites.*.mbid', $mbids);

        $this->asAccount($owner);
        foreach (['Public list' => true, 'Private list' => false] as $name => $isPublic) {
            $this->postJson('/api/v1/library/profile-album-lists', [
                'name' => $name, 'is_public' => $isPublic, 'albums' => [$mbids[0]],
            ])->assertOk();
        }
        $this->asAccount($visitor)->getJson($url)->assertOk()
            ->assertJsonPath('data.favourites.*.mbid', $mbids)
            ->assertJsonCount(1, 'data.lists')->assertJsonPath('data.lists.0.name', 'Public list');

        $this->asAccount($owner)->putJson('/api/v1/library/liner-notes', [
            'tagline' => 'Private bio',
            'featured' => [$mbids[1]],
        ])->assertOk();
        $this->asAccount($visitor)->getJson($url)->assertOk()
            ->assertJsonPath('data.favourites.*.mbid', [$mbids[1]]);

        $this->asAccount($owner)->putJson('/api/v1/library/profile-visibility', [
            'visible' => false, 'show_bio' => false,
        ])->assertOk();
        $this->asAccount($visitor)->getJson($url)->assertNotFound()->assertExactJson(['data' => null]);
    }

    public function test_public_profiles_expose_only_opted_in_data_and_scope_comment_permissions(): void
    {
        [$owner, $author] = User::factory()->count(2)->create()->all();
        $album = Album::factory()->create();
        $profile = '/api/v1/profiles/'.$owner->id.'/album-lists';
        $comments = '/api/v1/comments/profiles/'.$owner->id;
        $albumComments = '/api/v1/comments/albums/'.$album->musicbrainz_id;
        $settings = '/api/v1/library/profile-visibility';
        $this->getJson($profile)->assertNotFound();
        $this->getJson($comments)->assertNotFound();
        $this->postJson($albumComments, ['body' => 'Guest'])->assertUnauthorized();
        $this->asAccount($owner);
        $this->postJson('/api/v1/library/profile-album-lists', ['name' => 'Private records', 'albums' => [], 'is_public' => false])->assertOk();
        DB::table('liner_notes_profiles')->insert(['user_id' => $owner->id, 'tagline' => 'Optional bio']);
        $this->putJson($settings, ['visible' => true, 'show_bio' => false])->assertOk();
        $this->getJson($profile)->assertOk()->assertJsonCount(0, 'data.lists')->assertJsonPath('data.bio', null);
        $this->putJson($settings, ['visible' => true, 'show_bio' => true])->assertOk();

        $this->asAccount($author);
        $this->getJson($profile)->assertOk()->assertJsonPath('data.bio', 'Optional bio')
            ->assertJsonMissingPath('data.email')->assertJsonMissingPath('data.history')->assertJsonCount(0, 'data.lists');
        $this->postJson($comments, ['body' => str_repeat('a', 1001)])->assertUnprocessable();
        $profileId = $this->postJson($comments, ['body' => '<b>Plain text</b>'])->assertCreated()->json('data.id');
        $albumId = $this->postJson($albumComments, ['body' => 'Great record'])->assertCreated()->json('data.id');

        $this->asAccount($owner);
        $this->getJson($comments)->assertOk()->assertJsonPath('data.items.0.body', '<b>Plain text</b>');
        $this->deleteJson($albumComments.'/'.$albumId)->assertNotFound();
        $this->deleteJson($comments.'/'.$albumId)->assertNotFound();
        $this->deleteJson($comments.'/'.$profileId)->assertNoContent();
        $this->putJson($settings, ['visible' => false, 'show_bio' => false])->assertOk();
        $this->getJson($profile)->assertNotFound();
        $this->getJson($comments)->assertNotFound();

        $this->asAccount($author)->deleteJson($albumComments.'/'.$albumId)->assertNoContent();
    }

    public function test_comment_cursor_and_rate_limit(): void
    {
        $user = User::factory()->create();
        $album = Album::factory()->create();
        $endpoint = '/api/v1/comments/albums/'.$album->musicbrainz_id;
        for ($i = 1; $i <= 21; $i++) {
            DB::table('social_comments')->insert([
                'album_id' => $album->id, 'author_id' => $user->id, 'body' => 'Comment '.$i, 'created_at' => now(),
            ]);
        }
        $cursor = $this->getJson($endpoint)->assertOk()->assertJsonCount(20, 'data.items')->json('data.next_before');
        $this->getJson($endpoint.'?before='.$cursor)->assertOk()->assertJsonCount(1, 'data.items')
            ->assertJsonPath('data.items.0.body', 'Comment 1')->assertJsonPath('data.next_before', null);
        $this->asAccount($user);
        for ($i = 0; $i < 5; $i++) {
            $this->postJson($endpoint, ['body' => 'Another comment'])->assertCreated();
        }
        $this->postJson($endpoint, ['body' => 'Rate limited'])->assertTooManyRequests();
    }

    public function test_private_routes_and_account_precondition(): void
    {
        $this->getJson(self::API.'/code')->assertUnauthorized();
        $this->getJson(self::API.'/friends')->assertUnauthorized();
        $this->getJson(self::API.'/recommendations?direction=incoming')->assertUnauthorized();
        $this->postJson(self::API.'/friends')->assertUnauthorized();
        $user = User::factory()->create();
        $this->asAccount($user)->getJson(self::API.'/friends', ['X-Rotation-Account' => '999999'])->assertStatus(409);
    }

    public function test_invite_codes_rotate_and_cannot_invite_self(): void
    {
        $user = User::factory()->create();
        $other = User::factory()->create();
        $this->asAccount($user)->getJson(self::API.'/code')->assertOk()->assertJsonPath('data.code', null);
        $old = $this->putJson(self::API.'/code')->assertOk()->json('data.code');
        $code = $this->putJson(self::API.'/code')->assertOk()->json('data.code');
        $this->assertNotSame($old, $code);
        $this->postJson(self::API.'/friends', ['code' => $code])->assertNotFound();
        $this->asAccount($other)->postJson(self::API.'/friends', ['code' => $old])->assertNotFound();
        $this->assertDatabaseCount('friendships', 0);
    }

    public function test_friend_request_requires_recipient_acceptance_and_is_unique(): void
    {
        [$sender, $recipient, $outsider] = User::factory()->count(3)->create()->all();
        $code = $this->asAccount($recipient)->putJson(self::API.'/code')->assertOk()->json('data.code');
        $this->assertDatabaseHas('users', ['id' => $recipient->id, 'friend_code' => $code]);
        $this->asAccount($sender);
        $this->postJson(self::API.'/friends', ['code' => $code])->assertOk();
        $this->postJson(self::API.'/friends', ['code' => $code])->assertOk();
        $this->assertDatabaseCount('friendships', 1);
        $this->assertDatabaseHas('friendships', ['requested_by' => $sender->id]);
        $id = DB::table('friendships')->first()->id;
        $this->getJson(self::API.'/friends')->assertOk()->assertJsonPath('data.items.0.status', 'outgoing')->assertJsonMissingPath('data.items.0.email');
        $this->putJson(self::API.'/friends/'.$id.'/accept')->assertNotFound();
        $this->asAccount($outsider)->deleteJson(self::API.'/friends/'.$id)->assertNotFound();
        $this->asAccount($recipient)->getJson(self::API.'/friends')->assertJsonPath('data.items.0.status', 'incoming');
        $this->putJson(self::API.'/friends/'.$id.'/accept')->assertOk();
        $this->getJson(self::API.'/friends')->assertJsonPath('data.items.0.status', 'accepted');
        $this->deleteJson(self::API.'/friends/'.$id)->assertNoContent();
        $this->assertDatabaseCount('friendships', 0);
    }

    public function test_recommendations_require_accepted_friendship_and_are_idempotent(): void
    {
        Http::fake();
        [$sender, $recipient, $outsider] = User::factory()->count(3)->create()->all();
        $album = Album::factory()->create();
        $id = $this->connect($sender, $recipient);
        $this->send($sender, $id, $album);
        $this->send($sender, $id, $album);
        $this->assertDatabaseCount('recommendations', 1);
        $this->getJson(self::API.'/recommendations?direction=outgoing')->assertOk()->assertJsonPath('data.items.0.recipient', $recipient->name);
        $this->asAccount($outsider)->postJson(self::API.'/recommendations', ['friendship_id' => $id, 'album_mbid' => $album->musicbrainz_id])->assertNotFound();
        $this->getJson(self::API.'/recommendations?direction=incoming')->assertJsonCount(0, 'data.items');
        $this->asAccount($sender)->deleteJson(self::API.'/friends/'.$id)->assertNoContent();
        $this->postJson(self::API.'/recommendations', ['friendship_id' => $id, 'album_mbid' => $album->musicbrainz_id])->assertNotFound();
        Http::assertNothingSent();
    }

    public function test_recommendation_saves_and_listens_preserve_attribution(): void
    {
        [$sender, $recipient, $outsider] = User::factory()->count(3)->create()->all();
        $album = Album::factory()->create();
        $id = $this->send($sender, $this->connect($sender, $recipient), $album);
        $path = self::API.'/recommendations/'.$id;
        $this->putJson($path.'/save')->assertNotFound();
        $this->asAccount($outsider)->postJson($path.'/listen')->assertNotFound();
        $this->asAccount($recipient)->putJson($path.'/save')->assertOk()->assertJsonPath('data.status', 'saved');
        $this->putJson($path.'/save')->assertOk();
        $this->assertDatabaseCount('wishlist_entries', 1);
        $this->getJson('/api/v1/library/wishlist?source=friend')->assertOk()->assertJsonPath('data.0.recommended_by', $sender->name);
        $this->getJson('/api/v1/library/wishlist?source=self')->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/library/wishlist?'.http_build_query(['source' => 'friend', 'friend' => $sender->name]))->assertJsonCount(1, 'data');
        $this->getJson('/api/v1/library/wishlist?friend=unknown')->assertJsonCount(0, 'data');
        $key = ['Idempotency-Key' => '6f28e983-970c-45cb-bb1e-2bc084adec57'];
        $id = $this->postJson($path.'/listen', [], $key)->assertOk()->assertJsonPath('data.status', 'listened')->json('data.listening_event_id');
        $this->postJson($path.'/listen', [], $key)->assertOk()->assertHeader('Idempotency-Replayed', 'true')
            ->assertJsonPath('data.listening_event_id', $id);
        $this->postJson($path.'/listen')->assertOk();
        $this->assertDatabaseCount('listening_events', 2);
        $this->getJson('/api/v1/library/listening?source=friend')->assertOk()->assertJsonPath('data.0.recommended_by', $sender->name)->assertJsonCount(2, 'data');
        $this->assertDatabaseCount('album_ratings', 0);
    }

    public function test_existing_manual_wishlist_is_not_rewritten_and_dismissal_is_final(): void
    {
        [$sender, $recipient] = User::factory()->count(2)->create()->all();
        $album = Album::factory()->create();
        $otherAlbum = Album::factory()->create();
        $friend = $this->connect($sender, $recipient);
        $id = $this->send($sender, $friend, $album);
        $this->asAccount($recipient)->putJson('/api/v1/library/wishlist/'.$album->musicbrainz_id)->assertOk();
        $this->putJson(self::API.'/recommendations/'.$id.'/save')->assertOk();
        $this->assertDatabaseHas('wishlist_entries', ['user_id' => $recipient->id, 'album_id' => $album->id, 'recommendation_id' => null]);
        $this->asAccount($sender)->postJson(self::API.'/recommendations', ['friendship_id' => $friend, 'album_mbid' => $otherAlbum->musicbrainz_id])->assertOk();
        $id = DB::table('recommendations')->where('album_id', $otherAlbum->id)->value('id');
        $path = self::API.'/recommendations/'.$id;
        $this->asAccount($recipient)->putJson($path.'/dismiss')->assertOk();
        $this->postJson($path.'/listen')->assertStatus(409);
        $this->assertDatabaseCount('listening_events', 0);
    }

    public function test_wishlist_rating_order_is_owner_scoped(): void
    {
        $user = User::factory()->create();
        $other = User::factory()->create();
        [$a, $b, $c] = Album::factory()->count(3)->create()->all();
        foreach ([$a, $b, $c] as $album) {
            $user->wishlistEntries()->create(['album_id' => $album->id]);
        }
        $user->albumRatings()->create(['album_id' => $a->id, 'score' => 3]);
        $user->albumRatings()->create(['album_id' => $b->id, 'score' => 9]);
        $other->albumRatings()->create(['album_id' => $c->id, 'score' => 10]);
        $this->asAccount($user)->getJson('/api/v1/library/wishlist?sort=rating')->assertOk()
            ->assertJsonPath('data.0.album.mbid', $b->musicbrainz_id)
            ->assertJsonPath('data.1.album.mbid', $a->musicbrainz_id)
            ->assertJsonPath('data.2.album.mbid', $c->musicbrainz_id);
    }

    public function test_similar_album_suggestions_use_only_own_high_ratings_and_local_genres(): void
    {
        Http::fake();
        $user = User::factory()->create();
        $other = User::factory()->create();
        [$liked, $candidate, $listened, $otherLiked, $unrelated] = Album::factory()->count(5)->create()->all();
        $now = now();
        $genre = DB::table('genres')->insertGetId(['name' => 'shoegaze', 'created_at' => $now, 'updated_at' => $now]);
        $otherGenre = DB::table('genres')->insertGetId(['name' => 'jazz', 'created_at' => $now, 'updated_at' => $now]);
        foreach ([$liked, $candidate, $listened] as $album) {
            DB::table('album_genres')->insert(['album_id' => $album->id, 'genre_id' => $genre, 'vote_count' => 3]);
        }
        foreach ([$otherLiked, $unrelated] as $album) {
            DB::table('album_genres')->insert(['album_id' => $album->id, 'genre_id' => $otherGenre, 'vote_count' => 3]);
        }
        $user->albumRatings()->create(['album_id' => $liked->id, 'score' => 9]);
        $other->albumRatings()->create(['album_id' => $otherLiked->id, 'score' => 10]);
        $user->listeningEvents()->create(['album_id' => $listened->id, 'listened_at' => $now]);
        $this->asAccount($user)->getJson(self::API.'/suggestions')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.album.mbid', $candidate->musicbrainz_id)->assertJsonPath('data.0.matching_genres', 1);
        Http::assertNothingSent();
    }
}
