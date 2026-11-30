<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class AuthHardeningTest extends TestCase
{
    use RefreshDatabase;

    private const FOREIGN_ORIGIN = 'https://other.example.invalid';

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    public function test_private_profile_does_not_opt_in_to_cross_origin_reads(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user, 'web')->withHeader('Origin', self::FOREIGN_ORIGIN)
            ->getJson('/api/v1/auth/me')
            ->assertOk()
            ->assertHeaderMissing('Access-Control-Allow-Origin')
            ->assertHeaderMissing('Access-Control-Allow-Credentials');
    }

    public function test_csrf_bootstrap_does_not_opt_in_to_cross_origin_reads(): void
    {
        $this->withHeader('Origin', self::FOREIGN_ORIGIN)
            ->getJson('/sanctum/csrf-cookie')
            ->assertNoContent()
            ->assertHeaderMissing('Access-Control-Allow-Origin')
            ->assertHeaderMissing('Access-Control-Allow-Credentials');
    }

    public function test_login_preflight_does_not_authorize_foreign_origin(): void
    {
        $this->withHeaders([
            'Origin' => self::FOREIGN_ORIGIN,
            'Access-Control-Request-Method' => 'POST',
            'Access-Control-Request-Headers' => 'content-type,x-xsrf-token',
        ])->options('/api/v1/auth/login')
            ->assertHeaderMissing('Access-Control-Allow-Origin')
            ->assertHeaderMissing('Access-Control-Allow-Credentials');
    }

    public function test_public_catalogue_still_allows_cross_origin_reads_without_credentials(): void
    {
        Http::preventStrayRequests();

        $this->withHeader('Origin', self::FOREIGN_ORIGIN)
            ->getJson('/api/v1/catalogue/search?limit=0')
            ->assertUnprocessable()
            ->assertHeader('Access-Control-Allow-Origin', '*')
            ->assertHeaderMissing('Access-Control-Allow-Credentials');

        Http::assertNothingSent();
    }

    public function test_registration_rate_limit_rejects_sixth_request(): void
    {
        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/v1/auth/register', [])->assertUnprocessable();
        }

        $this->postJson('/api/v1/auth/register', [])->assertStatus(429)->assertHeader('Retry-After');
        $this->assertDatabaseCount('users', 0);
    }

    public function test_login_ip_rate_limit_applies_across_different_emails(): void
    {
        for ($i = 0; $i < 20; $i++) {
            $this->postJson('/api/v1/auth/login', [
                'email' => "listener{$i}@example.com",
                'password' => 'Wrong-password',
            ])->assertUnauthorized();
        }

        $this->postJson('/api/v1/auth/login', [
            'email' => 'another@example.com',
            'password' => 'Wrong-password',
        ])->assertStatus(429)->assertHeader('Retry-After');

        $this->assertGuest('web');
    }
}
