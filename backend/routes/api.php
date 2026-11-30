<?php

use App\Http\Controllers\AuthController;
use App\Http\Controllers\CatalogueController;
use Illuminate\Support\Facades\Route;

Route::prefix('v1/catalogue')->group(function () {
    Route::get('/search', [CatalogueController::class, 'search']);
    Route::get('/albums/{mbid}/releases', [CatalogueController::class, 'releases']);
    Route::get('/albums/{mbid}', [CatalogueController::class, 'album']);
    Route::get('/releases/{mbid}', [CatalogueController::class, 'release']);
});

// Session-backed first-party routes. Keep the public catalogue stateless.
Route::prefix('v1/auth')->middleware('web')->group(function () {
    Route::post('/register', [AuthController::class, 'register'])->middleware('throttle:auth-register');
    Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:auth-login');
    Route::get('/me', [AuthController::class, 'me'])->middleware('auth:sanctum');
    Route::post('/logout', [AuthController::class, 'logout'])->middleware('auth:sanctum');
});
