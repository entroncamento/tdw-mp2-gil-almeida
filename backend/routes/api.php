<?php

use App\Http\Controllers\ArchiveController;
use App\Http\Controllers\ArchiveStudioController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\CatalogueController;
use App\Http\Controllers\CollectionController;
use App\Http\Controllers\CommunityAlbumsController;
use App\Http\Controllers\LibraryActivityController;
use App\Http\Controllers\LocalCatalogueController;
use App\Http\Controllers\SocialController;
use App\Http\Controllers\WishlistController;
use App\Http\Middleware\EnsureLibraryAccount;
use Illuminate\Support\Facades\Route;

Route::get('v1/profiles/{user}/album-lists', [\App\Http\Controllers\ProfileAlbumListsController::class, 'publicProfile'])
    ->where('user', '[1-9][0-9]{0,17}')->middleware('throttle:60,1');

Route::get('v1/users/{username}/profile', [\App\Http\Controllers\ProfileAlbumListsController::class, 'publicProfileByUsername'])
    ->where('username', '[A-Za-z0-9_]{3,30}')->middleware('throttle:60,1');

Route::prefix('v1/catalogue')->group(function () {
    Route::get('/search', [CatalogueController::class, 'search']);
    Route::get('/discovery/search', [\App\Http\Controllers\DiscoveryController::class, 'search'])->middleware('throttle:60,1');
    Route::get('/discovery/match', [\App\Http\Controllers\DiscoveryController::class, 'match'])->middleware('throttle:30,1');
    Route::get('/local-search', LocalCatalogueController::class);
    Route::get('/community-albums', CommunityAlbumsController::class);
    Route::get('/artists/{mbid}', [CatalogueController::class, 'artist'])->whereUuid('mbid')->middleware('throttle:catalogue-detail');
    Route::get('/albums/{mbid}/releases', [CatalogueController::class, 'releases']);
    Route::get('/albums/{mbid}', [CatalogueController::class, 'album'])->middleware('throttle:catalogue-detail');
    Route::get('/releases/{mbid}', [CatalogueController::class, 'release'])->middleware('throttle:catalogue-detail');
});

// Session-backed first-party routes. Keep the public catalogue stateless.
Route::prefix('v1/auth')->middleware('web')->group(function () {
    Route::post('/register', [AuthController::class, 'register'])->middleware('throttle:auth-register');
    Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:auth-login');
    Route::get('/me', [AuthController::class, 'me'])->middleware('auth:sanctum');
    Route::post('/logout', [AuthController::class, 'logout'])->middleware('auth:sanctum');
});

Route::get('v1/comments/{kind}/{target}', [\App\Http\Controllers\SocialCommentsController::class, 'index'])
    ->whereIn('kind', ['profiles', 'albums'])->middleware('throttle:60,1');
Route::middleware(['web', 'auth:sanctum', EnsureLibraryAccount::class])->prefix('v1/comments')->group(function () {
    Route::post('/{kind}/{target}', [\App\Http\Controllers\SocialCommentsController::class, 'store'])
        ->whereIn('kind', ['profiles', 'albums'])->middleware('throttle:comment-write');
    Route::delete('/{kind}/{target}/{comment}', [\App\Http\Controllers\SocialCommentsController::class, 'destroy'])
        ->whereIn('kind', ['profiles', 'albums'])->where('comment', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
});

Route::prefix('v1/library')->middleware(['web', 'auth:sanctum', EnsureLibraryAccount::class])->group(function () {
    Route::get('/profile-visibility', [\App\Http\Controllers\ProfileAlbumListsController::class, 'visibility']);
    Route::put('/profile-visibility', [\App\Http\Controllers\ProfileAlbumListsController::class, 'updateVisibility'])->middleware('throttle:library-write');
    Route::get('/profile-album-lists', [\App\Http\Controllers\ProfileAlbumListsController::class, 'index']);
    Route::post('/profile-album-lists', [\App\Http\Controllers\ProfileAlbumListsController::class, 'save'])->middleware('throttle:library-write');
    Route::put('/profile-album-lists/{list}', [\App\Http\Controllers\ProfileAlbumListsController::class, 'save'])->where('list', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
    Route::delete('/profile-album-lists/{list}', [\App\Http\Controllers\ProfileAlbumListsController::class, 'destroy'])->where('list', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
    Route::get('/liner-notes', [\App\Http\Controllers\LinerNotesController::class, 'show']);
    Route::put('/liner-notes', [\App\Http\Controllers\LinerNotesController::class, 'update'])->middleware('throttle:library-write');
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
    Route::get('/unread', [SocialController::class, 'unread'])->middleware('throttle:60,1');
    Route::post('/seen', [SocialController::class, 'seen'])->middleware('throttle:60,1');
    Route::get('/lookup', [SocialController::class, 'lookup'])->middleware('throttle:15,1');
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
    Route::post('/recommendations/{recommendation}/listen', [SocialController::class, 'listen'])->where('recommendation', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
});

Route::prefix('v1/archive')->middleware(['web', 'auth:sanctum', EnsureLibraryAccount::class])->group(function () {
    Route::get('/artists', [ArchiveController::class, 'artists']);
    Route::get('/artists/{mbid}', [ArchiveController::class, 'artist'])->whereUuid('mbid');
    Route::get('/artists/{mbid}/listening', [ArchiveController::class, 'artistListening'])->whereUuid('mbid');
    Route::get('/artists/{mbid}/listening/history', [ArchiveController::class, 'artistListeningHistory'])->whereUuid('mbid');
    Route::get('/diary', [ArchiveController::class, 'diary']);
    Route::patch('/diary/{event}', [ArchiveController::class, 'note'])->where('event', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
    Route::get('/club', [ArchiveController::class, 'club']);
    Route::put('/sharing', [ArchiveController::class, 'sharing'])->middleware('throttle:library-write');
    Route::get('/collection', [ArchiveController::class, 'collection']);
    Route::patch('/collection/{item}', [ArchiveController::class, 'copy'])->where('item', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
    Route::get('/editions', [ArchiveController::class, 'editions']);
    Route::match(['PUT', 'DELETE'], '/editions/{mbid}', [ArchiveController::class, 'saveEdition'])->whereUuid('mbid')->middleware('throttle:library-write');
    Route::get('/dna', [ArchiveController::class, 'dna']);
    Route::get('/rated-albums', [ArchiveController::class, 'ratedAlbums']);
    Route::match(['GET', 'POST'], '/recommended-albums', \App\Http\Controllers\ArchiveRecommendationsController::class)->middleware('throttle:10,1');
    Route::get('/discover-albums', \App\Http\Controllers\ArchiveDiscoveryController::class)->middleware('throttle:20,1');
});

Route::prefix('v1/archive/studio')->middleware(['web', 'auth:sanctum', EnsureLibraryAccount::class])->group(function () {
    Route::get('/passports', [ArchiveStudioController::class, 'passports']);
    Route::get('/passports/{item}', [ArchiveStudioController::class, 'passport'])->where('item', '[1-9][0-9]{0,17}');
    Route::patch('/passports/{item}', [ArchiveStudioController::class, 'updatePassport'])->where('item', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
    Route::get('/records', [ArchiveStudioController::class, 'sessionRecords']);
    Route::get('/sessions', [ArchiveStudioController::class, 'sessions']);
    Route::post('/sessions', [ArchiveStudioController::class, 'createSession'])->middleware('throttle:library-write');
    Route::put('/sessions/{session}/complete', [ArchiveStudioController::class, 'completeSession'])->where('session', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
    Route::delete('/sessions/{session}', [ArchiveStudioController::class, 'deleteSession'])->where('session', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
    Route::get('/maps', [ArchiveStudioController::class, 'maps']);
    Route::get('/challenges', [ArchiveStudioController::class, 'challenges']);
    Route::post('/challenges', [ArchiveStudioController::class, 'createChallenge'])->middleware('throttle:library-write');
    Route::delete('/challenges/{challenge}', [ArchiveStudioController::class, 'deleteChallenge'])->where('challenge', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
    Route::get('/lastfm-import', [\App\Http\Controllers\LastFmImportController::class, 'show']);
    Route::post('/lastfm-import', [\App\Http\Controllers\LastFmImportController::class, 'store'])->middleware('throttle:library-write');
    Route::get('/scrobbles', [ArchiveStudioController::class, 'scrobbles']);
    Route::post('/scrobbles', [ArchiveStudioController::class, 'importScrobbles'])->middleware('throttle:library-write');
    Route::delete('/scrobbles', [ArchiveStudioController::class, 'clearScrobbles'])->middleware('throttle:library-write');
    Route::get('/yearbook', [ArchiveStudioController::class, 'yearbook']);
});

Route::prefix('v1/admin')->middleware(['web', 'auth:sanctum', EnsureLibraryAccount::class, \App\Http\Middleware\EnsureBackofficeAdmin::class])->group(function () {
    Route::get('/overview', [\App\Http\Controllers\BackofficeController::class, 'overview'])->middleware('throttle:60,1');
    Route::get('/users', [\App\Http\Controllers\BackofficeController::class, 'index'])->middleware('throttle:60,1');
    Route::get('/users/{id}', [\App\Http\Controllers\BackofficeController::class, 'user'])->where('id', '[1-9][0-9]{0,17}')->middleware('throttle:60,1');
    Route::put('/users/{id}/profile', [\App\Http\Controllers\BackofficeController::class, 'profile'])->where('id', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
    Route::put('/users/{id}/suspension', [\App\Http\Controllers\BackofficeController::class, 'suspension'])->where('id', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
    Route::get('/catalogue', [\App\Http\Controllers\BackofficeController::class, 'catalogue'])->middleware('throttle:60,1');
    Route::get('/catalogue/{kind}/{mbid}', [\App\Http\Controllers\BackofficeController::class, 'catalogueItem'])->whereIn('kind', ['artists', 'albums', 'editions'])->whereUuid('mbid')->middleware('throttle:60,1');
    Route::post('/catalogue/{kind}/{mbid}/refresh', [\App\Http\Controllers\BackofficeController::class, 'refreshCatalogue'])->whereIn('kind', ['artists', 'albums', 'editions'])->whereUuid('mbid')->middleware('throttle:library-write');
    Route::get('/moderation', [\App\Http\Controllers\BackofficeController::class, 'moderation'])->middleware('throttle:60,1');
    Route::delete('/moderation/{id}', [\App\Http\Controllers\BackofficeController::class, 'removeComment'])->where('id', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
    Route::get('/operations', [\App\Http\Controllers\BackofficeController::class, 'operations'])->middleware('throttle:60,1');
    Route::post('/operations/probe', [\App\Http\Controllers\BackofficeController::class, 'verifyWorker'])->middleware('throttle:library-write');
    Route::get('/activity', [\App\Http\Controllers\BackofficeController::class, 'activity'])->middleware('throttle:60,1');
    Route::put('/users/{id}/inner-sleeve', [\App\Http\Controllers\BackofficeController::class, 'setInnerSleeve'])
        ->where('id', '[1-9][0-9]{0,17}')->middleware('throttle:library-write');
});
