<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class AuthLifecycleTest extends TestCase
{
    use RefreshDatabase;

    private const PASSWORD = 'Rotation-local-test-123!';

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    private function registration(): array
    {
        return [
            'name' => 'Rotation User',
            'email' => 'Listener@Example.com',
            'password' => self::PASSWORD,
            'password_confirmation' => self::PASSWORD,
        ];
    }

    public function test_registration_hashes_password_and_authenticates_user(): void
    {
        $this->withSession(['_token' => 'before-registration']);
        $oldId = session()->getId();

        $response = $this->postJson('/api/v1/auth/register', $this->registration());
        $user = User::sole();

        $response->assertCreated()->assertExactJson(['data' => [
            'id' => $user->id,
            'name' => 'Rotation User',
            'email' => 'listener@example.com',
            'username' => 'rotation_user',
        ]]);
        $this->assertSame('rotation_user', $user->username);
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.username', 'rotation_user');
        $this->getJson('/api/v1/users/rotation_user/profile')->assertOk()
            ->assertJsonPath('data.name', 'Rotation User')->assertJsonPath('data.username', 'rotation_user')
            ->assertJsonPath('data.avatar_preset', null)->assertJsonCount(0, 'data.lists')
            ->assertJsonMissingPath('data.history');
        $this->getJson('/api/v1/library/liner-notes')->assertOk()->assertJsonPath('data.username', 'rotation_user');
        $this->assertNotSame(self::PASSWORD, $user->password);
        $this->assertTrue(Hash::check(self::PASSWORD, $user->password));
        $this->assertNull($user->email_verified_at);
        $this->assertAuthenticatedAs($user, 'web');
        $this->assertNotSame($oldId, session()->getId());
        $this->assertNotSame('before-registration', session()->token());
    }

    public function test_registration_resolves_case_insensitive_username_collisions_and_can_send_a_request(): void
    {
        $recipient = User::factory()->create(['name' => 'Rotation User', 'username' => 'ROTATION_USER']);
        User::factory()->create(['username' => 'rotation_user_2']);

        $response = $this->postJson('/api/v1/auth/register', [
            ...$this->registration(),
            'name' => 'Rotátion---User',
        ])->assertCreated();
        $sender = User::findOrFail($response->json('data.id'));

        $this->assertSame('rotation_user_3', $sender->username);
        $this->assertSame('ROTATION_USER', $recipient->fresh()->username);
        $this->getJson('/api/v1/social/lookup?username=%40rotation_user')
            ->assertOk()->assertJsonPath('data.username', 'ROTATION_USER')->assertJsonMissingPath('data.email');
        $this->postJson('/api/v1/social/friends', ['username' => '@rotation_user'])->assertOk();
        $this->assertDatabaseHas('friendships', ['requested_by' => $sender->id, 'low_user_id' => $recipient->id]);
    }

    public function test_username_migration_backfills_existing_accounts_without_reassigning_handles(): void
    {
        $legacy = User::factory()->create(['name' => 'entroncamento']);
        $existing = User::factory()->create(['name' => 'Different name', 'username' => 'chosen_handle']);
        $first = User::factory()->create(['name' => 'Live Mix', 'username' => 'Live_Mix']);
        $second = User::factory()->create(['name' => 'Live-Mix']);
        $fallback = User::factory()->create(['name' => '...']);

        $migration = require database_path('migrations/2026_12_06_120000_backfill_automatic_usernames.php');
        $migration->down();
        $migration->up();

        $this->assertSame('entroncamento', $legacy->fresh()->username);
        $this->assertSame('chosen_handle', $existing->fresh()->username);
        $this->assertSame('Live_Mix', $first->fresh()->username);
        $this->assertSame('live_mix_2', $second->fresh()->username);
        $this->assertSame('listener', $fallback->fresh()->username);
    }

    public function test_registration_can_choose_a_private_profile(): void
    {
        $this->postJson('/api/v1/auth/register', [...$this->registration(), 'public_profile' => false])
            ->assertCreated()->assertJsonPath('data.username', 'rotation_user');

        $this->assertDatabaseHas('users', ['username' => 'rotation_user', 'public_profile' => false]);
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.username', 'rotation_user');
        $this->getJson('/api/v1/users/rotation_user/profile')->assertNotFound()->assertExactJson(['data' => null]);
    }

    public function test_registration_rejects_invalid_input(): void
    {
        $this->postJson('/api/v1/auth/register', [
            'email' => 'not-an-email',
            'password' => 'short',
        ])->assertUnprocessable()->assertJsonValidationErrors(['name', 'email', 'password']);
        $this->assertDatabaseCount('users', 0);
        $this->assertGuest('web');
    }

    public function test_registration_rejects_passwords_over_bcrypt_byte_limit(): void
    {
        $payload = $this->registration();
        $payload['password'] = $payload['password_confirmation'] = str_repeat('é', 37);

        $this->postJson('/api/v1/auth/register', $payload)
            ->assertUnprocessable()->assertJsonValidationErrors('password');
        $this->assertDatabaseCount('users', 0);
    }

    public function test_registration_rejects_duplicate_normalized_email(): void
    {
        User::factory()->create(['email' => 'listener@example.com']);

        $this->postJson('/api/v1/auth/register', $this->registration())
            ->assertUnprocessable()->assertJsonValidationErrors('email');
        $this->assertDatabaseCount('users', 1);
        $this->assertGuest('web');
    }

    public function test_login_regenerates_session_and_returns_public_profile(): void
    {
        $user = User::factory()->create(['email' => 'listener@example.com', 'password' => Hash::make(self::PASSWORD)]);
        $this->withSession(['_token' => 'before-login']);
        $oldId = session()->getId();

        $this->postJson('/api/v1/auth/login', ['email' => 'Listener@Example.com', 'password' => self::PASSWORD])
            ->assertOk()->assertExactJson(['data' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
            ]]);

        $this->assertAuthenticatedAs($user, 'web');
        $this->assertNotSame($oldId, session()->getId());
        $this->assertNotSame('before-login', session()->token());
    }

    public function test_wrong_password_and_unknown_email_return_same_error(): void
    {
        User::factory()->create(['email' => 'listener@example.com', 'password' => Hash::make(self::PASSWORD)]);

        foreach (['listener@example.com', 'unknown@example.com'] as $email) {
            $this->postJson('/api/v1/auth/login', ['email' => $email, 'password' => 'Wrong-password'])
                ->assertUnauthorized()->assertExactJson(['message' => 'Invalid credentials.']);
        }

        $this->assertGuest('web');
    }

    public function test_logout_invalidates_session_and_rotates_csrf_token(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user, 'web')->withSession(['_token' => 'before-logout', 'private_data' => 'remove-me']);
        $oldId = session()->getId();

        $this->postJson('/api/v1/auth/logout')->assertNoContent()->assertSessionMissing('private_data');

        $this->assertGuest('web');
        $this->assertNotSame($oldId, session()->getId());
        $this->assertNotSame('before-logout', session()->token());
    }

    public function test_guest_cannot_log_out(): void
    {
        $this->postJson('/api/v1/auth/logout')->assertUnauthorized();
    }

    public function test_authenticated_user_cannot_register_another_account(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user, 'web')->postJson('/api/v1/auth/register', $this->registration())->assertStatus(409);
        $this->assertDatabaseCount('users', 1);
        $this->assertAuthenticatedAs($user, 'web');
    }

    public function test_login_rate_limit_rejects_sixth_attempt(): void
    {
        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/v1/auth/login', ['email' => 'listener@example.com', 'password' => 'Wrong-password'])
                ->assertUnauthorized();
        }

        $this->postJson('/api/v1/auth/login', ['email' => 'LISTENER@example.com', 'password' => 'Wrong-password'])
            ->assertStatus(429)->assertHeader('Retry-After');
        $this->assertGuest('web');
    }
}
