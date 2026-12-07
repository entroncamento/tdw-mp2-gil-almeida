<?php

namespace Tests\Feature;

use App\Models\Album;
use App\Models\Release;
use App\Models\ReleaseMedium;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

final class BackofficeTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/admin';

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    private function account(User $user): void
    {
        $this->app['auth']->guard('sanctum')->forgetUser();
        $this->actingAs($user->fresh(), 'web');
    }

    public function test_admin_reads_mutations_and_audits_are_account_scoped(): void
    {
        $admin = User::factory()->create();
        $friend = User::factory()->create(['username' => 'tomasbirra']);
        config(['backoffice.user_id' => $admin->id]);

        $this->getJson(self::API.'/users')->assertUnauthorized();
        $this->putJson(self::API."/users/$friend->id/inner-sleeve", ['enabled' => true])->assertUnauthorized();
        $this->account($friend);
        DB::table('profile_badges')->insert(['user_id' => $friend->id, 'badge' => 'owner']);
        $this->getJson(self::API.'/users')->assertForbidden();
        $this->putJson(self::API."/users/$friend->id/inner-sleeve", ['enabled' => true])->assertForbidden();

        $this->account($admin);
        $this->getJson(self::API.'/users?q=%40tomasbirra')->assertOk()->assertJsonPath('total', 1)
            ->assertJsonPath('data.0.username', 'tomasbirra')->assertJsonMissingPath('data.0.email');
        $this->getJson(self::API."/users/$friend->id")->assertOk()->assertJsonPath('counts.copies', 0);
        $this->putJson(self::API."/users/$friend->id/inner-sleeve", ['enabled' => true])->assertNoContent();
        $this->putJson(self::API."/users/$friend->id/inner-sleeve", ['enabled' => true])->assertNoContent();
        $this->assertDatabaseCount('backoffice_actions', 1);
        $this->getJson(self::API.'/activity')->assertJsonPath('data.0.action', 'Inner Sleeve granted');
        $this->putJson(self::API."/users/$admin->id/suspension", ['suspended' => true, 'reason' => 'Self test'])->assertUnprocessable();
        $this->putJson(self::API."/users/$friend->id/suspension", ['suspended' => true, 'reason' => 'Moderation test'])->assertOk();
        $this->account($friend);
        $this->getJson('/api/v1/auth/me')->assertForbidden();
        $this->account($admin);
        $this->putJson(self::API."/users/$friend->id/suspension", ['suspended' => false, 'reason' => 'Resolved'])->assertOk();
        $this->account($friend);
        $this->getJson('/api/v1/auth/me')->assertOk();
    }

    public function test_catalogue_and_comment_moderation_use_real_context(): void
    {
        $admin = User::factory()->create();
        $commenter = User::factory()->create();
        config(['backoffice.user_id' => $admin->id]);
        $album = Album::factory()->create(['title' => 'Dummy']);
        $release = Release::factory()->create(['album_id' => $album->id, 'title' => 'Dummy']);
        ReleaseMedium::factory()->create(['release_id' => $release->id, 'format' => '12" Vinyl']);
        $comment = DB::table('social_comments')->insertGetId([
            'author_id' => $commenter->id, 'album_id' => $album->id, 'body' => 'Find this comment', 'created_at' => now(),
        ]);

        $this->account($admin);
        $this->getJson(self::API.'/catalogue?kind=editions&q=Dummy')->assertOk()
            ->assertJsonPath('data.0.album', 'Dummy')->assertJsonPath('data.0.formats', '12" Vinyl');
        $this->getJson(self::API."/catalogue/editions/$release->musicbrainz_id")->assertOk()
            ->assertJsonPath('album_mbid', $album->musicbrainz_id);
        $this->getJson(self::API.'/moderation?q=Find')->assertOk()->assertJsonPath('data.0.id', $comment);
        $this->deleteJson(self::API."/moderation/$comment", ['reason' => 'Test removal'])->assertOk();
        $this->getJson("/api/v1/comments/albums/$album->musicbrainz_id")->assertJsonCount(0, 'data.items');
        $this->getJson(self::API.'/activity')->assertJsonPath('data.0.reason', 'Test removal');

        config(['services.musicbrainz.contact' => 'ci@example.invalid']);
        $group = ['id' => $album->musicbrainz_id, 'title' => 'Dummy', 'primary-type' => 'Album', 'artist-credit' => [
            ['name' => 'Portishead', 'artist' => ['id' => (string) \Illuminate\Support\Str::uuid(), 'name' => 'Portishead']],
        ]];
        Http::fake(['*' => Http::response($group)]);
        $this->postJson(self::API."/catalogue/albums/$album->musicbrainz_id/refresh")->assertOk();
        Http::assertSentCount(1);
        $this->getJson(self::API.'/activity')->assertJsonPath('data.0.action', 'Catalogue refreshed');
    }
}
