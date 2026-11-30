<?php

use App\Http\Controllers\CatalogueController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

Route::prefix('v1/catalogue')->group(function () {
    Route::get('/search', [CatalogueController::class, 'search']);
    Route::get('/albums/{mbid}/releases', [CatalogueController::class, 'releases']);
    Route::get('/albums/{mbid}', [CatalogueController::class, 'album']);
    Route::get('/releases/{mbid}', [CatalogueController::class, 'release']);
});

// Session-backed first-party routes. Keep the public catalogue stateless.
Route::prefix('v1/auth')->middleware('web')->group(function () {
    Route::get('/me', function (Request $request) {
        $user = $request->user();

        return response()->json([
            'data' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
            ],
        ])->header('Cache-Control', 'private, no-store');
    })->middleware('auth:sanctum');
});
