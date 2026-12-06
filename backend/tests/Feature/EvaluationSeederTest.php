<?php

namespace Tests\Feature;

use App\Models\User;
use Database\Seeders\EvaluationSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\TestCase;

final class EvaluationSeederTest extends TestCase
{
    use RefreshDatabase;

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    private function withDemoEnvironment(callable $run): void
    {
        $settings = ['SPINE_DEMO_ENABLED' => 'true'];
        foreach (['MAIN', 'FRIEND', 'GUEST'] as $slot) {
            $settings["SPINE_DEMO_{$slot}_PASSWORD"] = Str::random(24);
        }
        $original = [];
        foreach ($settings as $key => $value) {
            $original[$key] = getenv($key);
            putenv("$key=$value");
        }
        try {
            $run();
        } finally {
            foreach ($original as $key => $value) {
                putenv($value === false ? $key : "$key=$value");
            }
        }
    }

    public function test_the_demo_is_repeatable_offline_and_leaves_existing_users_alone(): void
    {
        Http::preventStrayRequests();
        $existing = User::factory()->create(['username' => 'real_listener', 'public_profile' => false]);

        $this->withDemoEnvironment(function () use ($existing) {
            $this->seed(EvaluationSeeder::class);
            $main = User::where('username', 'spine_demo_main')->firstOrFail();
            $this->assertTrue(Hash::check(getenv('SPINE_DEMO_MAIN_PASSWORD'), $main->password));
            $this->assertDatabaseCount('users', 4);
            $this->assertDatabaseCount('demo_seed_accounts', 3);
            $this->assertDatabaseCount('collection_items', 4);
            $this->assertDatabaseCount('liner_notes_picks', 4);
            $this->assertDatabaseCount('friendships', 3);
            $this->assertDatabaseCount('recommendations', 6);
            $this->assertDatabaseCount('social_comments', 2);
            $this->assertDatabaseCount('lastfm_scrobbles', 24);

            $release = DB::table('releases')->where('musicbrainz_id', '3cefa359-a572-4bc8-b7c3-e69a542bc5e2')->value('id');
            $copies = DB::table('collection_items')->where('user_id', $main->id)->where('release_id', $release)->orderBy('id');
            $this->assertSame(['NM', 'VG'], $copies->pluck('condition')->all());
            $copies->where('condition', 'VG')->update(['notes' => 'Edited at the demo']);
            $this->seed(EvaluationSeeder::class);

            $this->assertDatabaseCount('users', 4);
            $this->assertDatabaseCount('collection_items', 4);
            $this->assertDatabaseCount('recommendations', 6);
            $this->assertDatabaseCount('social_comments', 2);
            $this->assertDatabaseCount('lastfm_scrobbles', 24);
            $this->assertDatabaseHas('collection_items', ['user_id' => $main->id, 'notes' => 'Edited at the demo']);
            $this->assertDatabaseHas('users', ['id' => $existing->id, 'username' => 'real_listener', 'public_profile' => false]);
        });
    }

    public function test_reserved_username_collision_aborts_without_partial_data(): void
    {
        User::factory()->create(['username' => 'SPINE_DEMO_GUEST']);

        $this->withDemoEnvironment(function () {
            try {
                $this->seed(EvaluationSeeder::class);
                $this->fail('A reserved username collision was accepted.');
            } catch (RuntimeException $error) {
                $this->assertStringContainsString('already in use', $error->getMessage());
            }
        });

        $this->assertDatabaseCount('users', 1);
        $this->assertDatabaseCount('demo_seed_accounts', 0);
        $this->assertDatabaseCount('albums', 0);
    }
}
