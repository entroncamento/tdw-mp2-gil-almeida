<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('releases', function (Blueprint $table) {
            $table->id();
            $table->foreignId('album_id')
                ->constrained('albums')
                ->cascadeOnDelete();

            $table->uuid('musicbrainz_id')->unique();
            $table->string('title');
            $table->string('release_date', 10)->nullable();
            $table->string('country', 2)->nullable();
            $table->string('barcode')->nullable();
            $table->string('status', 50)->nullable();
            $table->text('disambiguation')->nullable();
            $table->timestampTz('last_synced_at')->nullable();
            $table->timestampsTz();

            $table->index(['album_id', 'release_date']);
        });

        Schema::create('release_media', function (Blueprint $table) {
            $table->id();
            $table->foreignId('release_id')
                ->constrained('releases')
                ->cascadeOnDelete();

            $table->integer('position');
            $table->string('format')->nullable();
            $table->string('title')->nullable();
            $table->integer('track_count')->nullable();
            $table->timestampsTz();

            $table->unique(['release_id', 'position']);
        });

        Schema::create('recordings', function (Blueprint $table) {
            $table->id();
            $table->uuid('musicbrainz_id')->unique();
            $table->string('title');
            $table->integer('duration_ms')->nullable();
            $table->timestampTz('last_synced_at')->nullable();
            $table->timestampsTz();
        });

        Schema::create('tracks', function (Blueprint $table) {
            $table->id();
            $table->foreignId('medium_id')
                ->constrained('release_media')
                ->cascadeOnDelete();

            $table->foreignId('recording_id')
                ->constrained('recordings')
                ->restrictOnDelete();

            $table->uuid('musicbrainz_id')->unique();
            $table->integer('position');
            $table->string('number', 32);
            $table->string('title');
            $table->integer('duration_ms')->nullable();
            $table->timestampsTz();

            $table->unique(['medium_id', 'position']);
            $table->index('recording_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('tracks');
        Schema::dropIfExists('recordings');
        Schema::dropIfExists('release_media');
        Schema::dropIfExists('releases');
    }
};
