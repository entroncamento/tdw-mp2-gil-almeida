<?php

namespace Tests\Feature;

use App\Models\Album;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

class LinerNotesTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/library/liner-notes';

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    private function account(User $user): void
    {
        $this->app['auth']->guard('sanctum')->forgetUser();
        $this->actingAs($user, 'web');
    }

    public function test_private_profile_can_start_empty_and_saves_all_three_picks_for_its_owner(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $this->getJson(self::API)->assertUnauthorized();
        $this->putJson(self::API, ['tagline' => null, 'picks' => []])->assertUnauthorized();

        $this->account($owner);
        $this->getJson(self::API)->assertOk()->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('data.name', $owner->name)->assertJsonPath('data.tagline', null)
            ->assertJsonCount(0, 'data.picks')->assertJsonCount(0, 'data.rotation');

        $albums = Album::factory()->count(3)->create();
        $roles = ['on_repeat', 'changed_my_taste', 'hidden_gem'];
        $body = ['tagline' => 'A good side B.', 'picks' => $albums->map(fn (Album $album, int $i) => [
            'role' => $roles[$i], 'mbid' => $album->musicbrainz_id, 'note' => 'Note '.$i,
        ])->all()];
        $this->putJson(self::API, $body)->assertOk()->assertJsonCount(3, 'data.picks');
        $saved = collect($this->getJson(self::API)->assertOk()->assertJsonPath('data.tagline', $body['tagline'])->json('data.picks'))->keyBy('role');
        foreach ($body['picks'] as $pick) {
            $this->assertSame($pick['note'], $saved[$pick['role']]['note']);
            $this->assertSame($pick['mbid'], $saved[$pick['role']]['album']['mbid']);
        }

        $this->account($other);
        $this->getJson(self::API, ['X-Rotation-Account' => (string) $owner->id])->assertConflict();
        $this->putJson(self::API, ['tagline' => 'Another copy', 'picks' => []])->assertOk()->assertJsonCount(0, 'data.picks');
        $this->account($owner);
        $this->getJson(self::API)->assertOk()->assertJsonCount(3, 'data.picks')->assertJsonPath('data.tagline', $body['tagline']);
    }

    public function test_avatar_preset_is_private_validated_and_can_be_cleared(): void
    {
        [$owner, $other] = User::factory()->count(2)->create()->all();
        $body = ['tagline' => null, 'featured' => []];
        $this->account($owner);
        $this->putJson(self::API, $body + ['avatar_preset' => 'disc'])->assertOk()
            ->assertJsonPath('data.avatar_preset', 'disc');
        $this->putJson(self::API, $body + ['avatar_preset' => 'https://example.test/avatar.png'])
            ->assertUnprocessable()->assertJsonValidationErrors('avatar_preset');
        $this->putJson(self::API, $body)->assertOk()->assertJsonPath('data.avatar_preset', 'disc');
        $this->assertSame('disc', $owner->fresh()->avatar_preset);
        $this->account($owner->fresh());
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.avatar_preset', 'disc');

        $this->account($other);
        $this->getJson(self::API)->assertOk()->assertJsonPath('data.avatar_preset', null);
        $this->account($owner->fresh());
        $this->putJson(self::API, $body + ['avatar_preset' => null])->assertOk()
            ->assertJsonPath('data.avatar_preset', null);
        $this->assertNull($owner->fresh()->avatar_preset);
    }

    public function test_featured_editor_keeps_legacy_notes_through_reordering_and_removal(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();
        [$first, $second] = Album::factory()->count(2)->create()->all();
        $this->account($owner);
        $this->putJson(self::API, ['tagline' => null, 'picks' => [
            ['role' => 'on_repeat', 'mbid' => $first->musicbrainz_id, 'note' => 'First note'],
            ['role' => 'hidden_gem', 'mbid' => $second->musicbrainz_id, 'note' => 'Second note'],
        ]])->assertOk();

        $reordered = collect($this->putJson(self::API, [
            'tagline' => 'New bio', 'featured' => [$second->musicbrainz_id, $first->musicbrainz_id],
        ])->assertOk()->assertJsonPath('data.tagline', 'New bio')->json('data.picks'))->keyBy('role');
        $this->assertSame($second->musicbrainz_id, $reordered['on_repeat']['album']['mbid']);
        $this->assertSame('Second note', $reordered['on_repeat']['note']);
        $this->assertSame('First note', $reordered['changed_my_taste']['note']);

        $this->putJson(self::API, ['tagline' => 'New bio', 'featured' => [$second->musicbrainz_id]])
            ->assertOk()->assertJsonCount(1, 'data.picks')->assertJsonMissing(['note' => 'First note']);
        $archive = DB::table('liner_notes_profiles')->where('user_id', $owner->id)->value('archived_notes');
        $this->assertSame('First note', json_decode($archive, true, flags: JSON_THROW_ON_ERROR)[0]['note']);

        $this->account($other);
        $this->getJson(self::API)->assertOk()->assertJsonCount(0, 'data.picks');
    }

    public function test_four_favourites_and_liked_albums_are_independent_and_private(): void
    {
        [$owner, $other] = User::factory()->count(2)->create()->all();
        $albums = Album::factory()->count(5)->create()->pluck('musicbrainz_id')->all();
        $body = ['tagline' => null, 'featured' => array_slice($albums, 0, 4), 'liked' => [$albums[4], $albums[0]]];

        $this->account($owner);
        $this->putJson(self::API, $body)->assertOk()->assertJsonCount(4, 'data.picks')
            ->assertJsonPath('data.liked.0.mbid', $albums[4])->assertJsonPath('data.liked.1.mbid', $albums[0]);
        $this->putJson(self::API, array_replace($body, ['featured' => $albums]))
            ->assertUnprocessable()->assertJsonValidationErrors('featured');
        $this->account($other);
        $this->getJson(self::API)->assertOk()->assertJsonCount(0, 'data.picks')->assertJsonCount(0, 'data.liked');

        $this->account($owner);
        $this->putJson(self::API, array_replace($body, ['liked' => []]))->assertOk()
            ->assertJsonCount(4, 'data.picks')->assertJsonCount(0, 'data.liked');
    }

    public function test_custom_lists_publish_only_public_lists_on_the_owners_profile(): void
    {
        [$owner, $viewer] = User::factory()->count(2)->create()->all();
        $albums = Album::factory()->count(2)->create()->pluck('musicbrainz_id')->all();
        $route = '/api/v1/library/profile-album-lists';
        $public = '/api/v1/profiles/'.$owner->id.'/album-lists';
        $private = ['name' => 'Childhood albums', 'is_public' => false, 'albums' => $albums];
        $this->account($owner);
        $this->postJson($route, $private)->assertOk()->assertJsonCount(1, 'data.lists');
        $this->getJson($public)->assertNotFound();
        $data = $this->postJson($route, ['name' => 'All-time favourites', 'is_public' => true, 'albums' => array_reverse($albums)])
            ->assertOk()->assertJsonCount(2, 'data.lists');
        $list = $data->json('data.lists.1.id');

        $this->account($viewer);
        $this->getJson($route)->assertOk()->assertJsonCount(0, 'data.lists');
        $this->putJson($route.'/'.$list, $private)->assertNotFound();
        $this->deleteJson($route.'/'.$list)->assertNotFound();
        $this->getJson($public)->assertOk()->assertJsonCount(1, 'data.lists')
            ->assertJsonPath('data.lists.0.name', 'All-time favourites')
            ->assertJsonPath('data.lists.0.albums.0.mbid', $albums[1])
            ->assertJsonMissingPath('data.email');
        $this->account($owner);
        $this->putJson($route.'/'.$list, $private)->assertOk()->assertJsonCount(2, 'data.lists');
        $this->getJson($public)->assertNotFound();
        $this->deleteJson($route.'/'.$list)->assertOk()->assertJsonCount(1, 'data.lists');
    }

    public function test_rotation_uses_the_four_most_recent_distinct_albums_of_the_signed_in_account(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $albums = Album::factory()->count(6)->create();
        foreach ($albums->take(5) as $i => $album) {
            $owner->listeningEvents()->create(['album_id' => $album->id, 'listened_at' => now()->subMinutes(20 - $i)]);
        }
        $owner->listeningEvents()->create(['album_id' => $albums[2]->id, 'listened_at' => now()->subMinute()]);
        $other->listeningEvents()->create(['album_id' => $albums[5]->id, 'listened_at' => now()]);

        $this->account($owner);
        $this->getJson(self::API)->assertOk()->assertJsonPath('data.rotation.*.mbid', [
            $albums[2]->musicbrainz_id, $albums[4]->musicbrainz_id, $albums[3]->musicbrainz_id, $albums[1]->musicbrainz_id,
        ]);
    }

    public function test_invalid_or_missing_album_does_not_replace_the_saved_profile(): void
    {
        $owner = User::factory()->create();
        $album = Album::factory()->create();
        $this->account($owner);
        $entry = ['role' => 'on_repeat', 'mbid' => $album->musicbrainz_id, 'note' => null];
        $this->putJson(self::API, ['tagline' => 'Saved', 'picks' => [$entry]])->assertOk();
        $this->putJson(self::API, ['tagline' => null, 'picks' => [$entry, [
            'role' => 'hidden_gem', 'mbid' => strtoupper($album->musicbrainz_id), 'note' => null,
        ]]])->assertUnprocessable();
        config(['services.musicbrainz.contact' => 'test@example.invalid']);
        Http::preventStrayRequests();
        Http::fake(['musicbrainz.org/*' => Http::response([], 404)]);
        $this->putJson(self::API, ['tagline' => 'Not saved', 'picks' => [array_replace($entry, ['mbid' => (string) Str::uuid()])]])
            ->assertNotFound();
        $this->getJson(self::API)->assertOk()->assertJsonPath('data.tagline', 'Saved')
            ->assertJsonPath('data.picks.0.album.mbid', $album->musicbrainz_id);
    }
}
