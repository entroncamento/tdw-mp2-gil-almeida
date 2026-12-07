<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class EnsureBackofficeAdmin
{
    public function handle(Request $request, Closure $next): Response
    {
        abort_unless($request->user()->canAccessBackoffice(), 403);
        return $next($request);
    }
}
