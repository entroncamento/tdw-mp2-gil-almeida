<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('artists', function (Blueprint $table) {
            $table->id();
            $table->uuid('musicbrainz_id')->unique();
            $table->string('name');
            $table->string('sort_name')->nullable();
            $table->timestampTz('last_synced_at')->nullable();
            $table->timestampsTz();
        });

        Schema::create('albums', function (Blueprint $table) {
            $table->id();
            $table->uuid('musicbrainz_id')->unique();
            $table->string('title');
            $table->string('first_release_date', 10)->nullable();
            $table->string('primary_type', 50)->nullable();
            $table->jsonb('secondary_types')->nullable();
            $table->timestampTz('last_synced_at')->nullable();
            $table->timestampsTz();
        });

        Schema::create('album_artists', function (Blueprint $table) {
            $table->foreignId('album_id')
                ->constrained('albums')
                ->cascadeOnDelete();

            $table->foreignId('artist_id')
                ->constrained('artists')
                ->restrictOnDelete();

            $table->integer('position');
            $table->string('credited_name');
            $table->string('join_phrase')->default('');

            $table->primary(['album_id', 'position']);
            $table->index(['artist_id', 'album_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('album_artists');
        Schema::dropIfExists('albums');
        Schema::dropIfExists('artists');
    }
};
