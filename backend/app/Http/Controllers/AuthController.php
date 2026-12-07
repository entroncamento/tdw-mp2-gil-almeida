<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Services\Library\Usernames;
use Closure;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;

class AuthController extends Controller
{
    public function register(Request $request): JsonResponse
    {
        if (Auth::guard('web')->check()) {
            return response()->json(['message' => 'Already authenticated.'], 409);
        }

        $this->normalizeEmail($request);

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'public_profile' => ['sometimes', 'required', 'boolean'],
            'email' => ['required', 'string', 'email', 'max:255', 'unique:users,email'],
            'password' => ['bail', 'required', 'string', 'min:12', 'confirmed', $this->passwordBytes()],
        ]);

        try {
            $password = Hash::make($validated['password']);
            $user = DB::transaction(function () use ($validated, $password) {
                Usernames::lock();

                $user = new User([
                    'name' => $validated['name'],
                    'email' => $validated['email'],
                    'password' => $password,
                ]);
                $user->username = Usernames::availableFor($user->name);
                $user->public_profile = (bool) ($validated['public_profile'] ?? true);
                $user->save();

                // Registration already holds the username transaction lock.
                $serial = 1 + (int) DB::table('profile_badges')->max('serial');
                if ($serial <= 100) {
                    DB::table('profile_badges')->insert([
                        'user_id' => $user->id, 'badge' => 'first_pressing', 'serial' => $serial,
                    ]);
                }

                return $user;
            });
        } catch (UniqueConstraintViolationException) {
            // The database also protects against simultaneous registrations.
            throw ValidationException::withMessages(['email' => ['The email has already been taken.']]);
        }

        Auth::guard('web')->login($user);
        $request->session()->regenerate(true);

        return $this->profile($user, 201);
    }

    public function login(Request $request): JsonResponse
    {
        if (Auth::guard('web')->check()) {
            return response()->json(['message' => 'Already authenticated.'], 409);
        }

        $this->normalizeEmail($request);

        $credentials = $request->validate([
            'email' => ['required', 'string', 'email', 'max:255'],
            'password' => ['bail', 'required', 'string', $this->passwordBytes()],
        ]);

        if (! Auth::guard('web')->attempt($credentials)) {
            return response()->json(['message' => 'Invalid credentials.'], 401)
                ->header('Cache-Control', 'private, no-store');
        }

        $request->session()->regenerate(true);

        if (Auth::guard('web')->user()->suspended_at !== null) {
            $this->logout($request);

            return response()->json(['message' => 'This account is suspended.'], 403)
                ->header('Cache-Control', 'private, no-store');
        }

        return $this->profile(Auth::guard('web')->user());
    }

    public function logout(Request $request): Response
    {
        Auth::guard('web')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return response()->noContent()->header('Cache-Control', 'private, no-store');
    }

    public function me(Request $request): JsonResponse
    {
        return $this->profile($request->user());
    }

    private function profile(User $user, int $status = 200): JsonResponse
    {
        return response()->json([
            'data' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                ...($user->username === null ? [] : ['username' => $user->username]),
                ...($user->avatar_preset === null ? [] : ['avatar_preset' => $user->avatar_preset]),
            ],
        ], $status)->header('Cache-Control', 'private, no-store');
    }

    private function normalizeEmail(Request $request): void
    {
        if (is_string($request->input('email'))) {
            $request->merge(['email' => mb_strtolower(trim($request->input('email')))]);
        }
    }

    private function passwordBytes(): Closure
    {
        return function (string $attribute, mixed $value, Closure $fail): void {
            if (strlen($value) > 72 || str_contains($value, "\0")) {
                $fail('The password must be at most 72 bytes and contain no null bytes.');
            }
        };
    }
}
