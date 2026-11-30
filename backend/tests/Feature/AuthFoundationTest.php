<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class AuthFoundationTest extends TestCase
{
    use RefreshDatabase;

    protected function beforeRefreshingDatabase(): void
    {
        $this->assertTrue(app()->environment('testing'));
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('rotation_test', DB::selectOne('SELECT current_database() AS name')->name);
    }

    public function test_guest_cannot_read_private_profile(): void
    {
        $this->getJson('/api/v1/auth/me')->assertUnauthorized();
    }

    public function test_web_guard_user_can_read_only_public_profile_fields(): void
    {
        $user = User::factory()->create();

        $response = $this->actingAs($user, 'web')->getJson('/api/v1/auth/me');

        $response->assertOk()->assertExactJson([
            'data' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
            ],
        ]);

        $this->assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
    }

    public function test_csrf_bootstrap_sets_cookies_and_persists_session(): void
    {
        config([
            'session.driver' => 'database',
            'session.http_only' => true,
            'session.same_site' => 'lax',
            'session.encrypt' => true,
        ]);

        $response = $this->getJson('/sanctum/csrf-cookie');

        $response->assertNoContent()
            ->assertCookie(config('session.cookie'))
            ->assertCookie('XSRF-TOKEN');

        $session = $response->getCookie(config('session.cookie'), false);
        $xsrf = $response->getCookie('XSRF-TOKEN', false);

        $this->assertTrue($session->isHttpOnly());
        $this->assertFalse($xsrf->isHttpOnly());
        $this->assertSame('lax', $session->getSameSite());
        $this->assertDatabaseCount('sessions', 1);
    }

    public function test_public_catalogue_does_not_start_session(): void
    {
        Http::preventStrayRequests();
        config(['session.driver' => 'database']);

        $this->withHeader('Referer', 'http://127.0.0.1:8443/')
            ->getJson('/api/v1/catalogue/search?limit=0')
            ->assertUnprocessable()
            ->assertCookieMissing(config('session.cookie'));

        $this->assertDatabaseCount('sessions', 0);
        Http::assertNothingSent();
    }
}
