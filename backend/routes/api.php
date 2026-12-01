<?php

use App\Http\Controllers\AuthController;
use App\Http\Controllers\CatalogueController;
use App\Http\Controllers\CollectionController;
use App\Http\Controllers\LibraryActivityController;
use App\Http\Controllers\LocalCatalogueController;
use App\Http\Controllers\SocialController;
use App\Http\Controllers\WishlistController;
use App\Http\Middleware\EnsureLibraryAccount;
use Illuminate\Support\Facades\Route;

Route::prefix('v1/catalogue')->group(function () {
    Route::get('/search', [CatalogueController::class, 'search']);
    Route::get('/local-search', LocalCatalogueController::class);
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

Route::prefix('v1/library')->middleware(['web', 'auth:sanctum', EnsureLibraryAccount::class])->group(function () {
    Route::get('/wishlist', [WishlistController::class, 'index']);
    Route::get('/wishlist/{mbid}', [WishlistController::class, 'show']);
    Route::put('/wishlist/{mbid}', [WishlistController::class, 'store'])->middleware('throttle:library-write');
    Route::delete('/wishlist/{mbid}', [WishlistController::class, 'destroy'])->middleware('throttle:library-write');

    Route::get('/listening', [LibraryActivityController::class, 'listening']);
    Route::post('/listening/{mbid}', [LibraryActivityController::class, 'recordListen'])->middleware('throttle:library-write');
    Route::delete('/listening/{event}', [LibraryActivityController::class, 'deleteListen'])->where('event', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');

    Route::get('/ratings', [LibraryActivityController::class, 'ratings']);
    Route::get('/ratings/{mbid}', [LibraryActivityController::class, 'showRating']);
    Route::put('/ratings/{mbid}', [LibraryActivityController::class, 'storeRating'])->middleware('throttle:library-write');
    Route::delete('/ratings/{mbid}', [LibraryActivityController::class, 'deleteRating'])->middleware('throttle:library-write');

    Route::get('/collection', [CollectionController::class, 'index']);
    Route::post('/collection/releases/{mbid}', [CollectionController::class, 'store'])->middleware('throttle:library-write');
    Route::get('/collection/{item}', [CollectionController::class, 'show'])->where('item', '[1-9][0-9]{0,17}');
    Route::patch('/collection/{item}', [CollectionController::class, 'update'])->where('item', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
    Route::delete('/collection/{item}', [CollectionController::class, 'destroy'])->where('item', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
});

Route::prefix('v1/social')->middleware(['web', 'auth:sanctum', EnsureLibraryAccount::class])->group(function () {
    Route::get('/code', [SocialController::class, 'code']);
    Route::put('/code', [SocialController::class, 'rotateCode'])->middleware('throttle:library-write');
    Route::get('/friends', [SocialController::class, 'friends']);
    Route::post('/friends', [SocialController::class, 'invite'])->middleware('throttle:library-write');
    Route::put('/friends/{friend}/accept', [SocialController::class, 'accept'])->where('friend', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
    Route::delete('/friends/{friend}', [SocialController::class, 'remove'])->where('friend', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
    Route::get('/suggestions', [SocialController::class, 'suggestions']);
    Route::get('/recommendations', [SocialController::class, 'recommendations']);
    Route::post('/recommendations', [SocialController::class, 'recommend'])->middleware('throttle:library-write');
    Route::put('/recommendations/{recommendation}/{action}', [SocialController::class, 'respond'])->where('recommendation', '[1-9][0-9]{0,17}')->whereIn('action', ['save', 'dismiss'])->middleware('throttle:library-write');
    Route::post('/recommendations/{recommendation}/{action}', [SocialController::class, 'respond'])->where('recommendation', '[1-9][0-9]{0,17}')->where('action', 'listen')->middleware('throttle:library-write');
});
