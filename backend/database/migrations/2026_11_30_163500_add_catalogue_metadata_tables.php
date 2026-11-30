<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('genres', function (Blueprint $table) {
            $table->id();
            $table->string('name')->unique();
            $table->timestampsTz();
        });

        Schema::create('album_genres', function (Blueprint $table) {
            $table->foreignId('album_id')->constrained()->cascadeOnDelete();
            $table->foreignId('genre_id')->constrained()->restrictOnDelete();
            $table->integer('vote_count');
            $table->primary(['album_id', 'genre_id']);
            $table->index(['genre_id', 'album_id']);
        });

        Schema::create('labels', function (Blueprint $table) {
            $table->id();
            $table->uuid('musicbrainz_id')->unique();
            $table->string('name');
            $table->timestampsTz();
        });

        Schema::create('release_labels', function (Blueprint $table) {
            $table->foreignId('release_id')->constrained()->cascadeOnDelete();
            $table->foreignId('label_id')->nullable()->constrained()->restrictOnDelete();
            $table->integer('position');
            $table->string('catalogue_number')->nullable();
            $table->primary(['release_id', 'position']);
            $table->index(['label_id', 'release_id']);
        });

        Schema::table('albums', function (Blueprint $table) {
            $table->timestampTz('genres_synced_at')->nullable();
        });

        Schema::table('releases', function (Blueprint $table) {
            $table->timestampTz('labels_synced_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('releases', function (Blueprint $table) {
            $table->dropColumn('labels_synced_at');
        });

        Schema::table('albums', function (Blueprint $table) {
            $table->dropColumn('genres_synced_at');
        });

        Schema::dropIfExists('release_labels');
        Schema::dropIfExists('labels');
        Schema::dropIfExists('album_genres');
        Schema::dropIfExists('genres');
    }
};
