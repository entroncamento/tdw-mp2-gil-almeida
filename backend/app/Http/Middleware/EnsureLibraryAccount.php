<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureLibraryAccount
{
    public function handle(Request $request, Closure $next): Response
    {
        // Optional account precondition for clients that cache private data. Never use
        // this header to select the owner: authentication still comes from Sanctum.
        $expected = $request->header('X-Rotation-Account');
        if ($expected !== null && $expected !== (string) $request->user()->getAuthIdentifier()) {
            return response()->json(['error' => ['code' => 'account_changed', 'message' => 'The active account has changed.']], 409)
                ->header('Cache-Control', 'no-store');
        }

        return $next($request);
    }
}
