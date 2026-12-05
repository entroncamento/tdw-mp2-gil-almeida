<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('collection_items', function (Blueprint $table) {
            $table->unsignedInteger('purchase_cents')->nullable();
            $table->string('purchase_currency', 3)->nullable();
            $table->string('purchase_source', 160)->nullable();
        });
        Schema::create('record_passport_history', function (Blueprint $table) {
            $table->id();
            $table->foreignId('collection_item_id')->constrained()->cascadeOnDelete();
            $table->jsonb('changes');
            $table->timestampTz('created_at')->useCurrent();
            $table->index(['collection_item_id', 'id']);
        });
        Schema::create('listening_sessions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('title', 120);
            $table->text('notes')->nullable();
            $table->timestampTz('completed_at')->nullable();
            $table->timestampsTz();
            $table->index(['user_id', 'id']);
        });
        Schema::create('listening_session_albums', function (Blueprint $table) {
            $table->foreignId('listening_session_id')->constrained()->cascadeOnDelete();
            $table->foreignId('album_id')->constrained()->restrictOnDelete();
            $table->integer('position');
            $table->primary(['listening_session_id', 'position']);
            $table->unique(['listening_session_id', 'album_id']);
        });
        Schema::create('listening_challenges', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('title', 120);
            $table->string('metric', 16);
            $table->unsignedInteger('target');
            $table->date('starts_on');
            $table->date('ends_on');
            $table->timestampsTz();
            $table->index(['user_id', 'id']);
        });
        Schema::create('lastfm_scrobbles', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('fingerprint', 64);
            $table->string('artist', 512);
            $table->string('album', 512)->nullable();
            $table->string('track', 512);
            $table->timestampTz('played_at');
            $table->unique(['user_id', 'fingerprint']);
            $table->index(['user_id', 'played_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('lastfm_scrobbles');
        Schema::dropIfExists('listening_challenges');
        Schema::dropIfExists('listening_session_albums');
        Schema::dropIfExists('listening_sessions');
        Schema::dropIfExists('record_passport_history');
        Schema::table('collection_items', fn (Blueprint $table) => $table->dropColumn(['purchase_cents', 'purchase_currency', 'purchase_source']));
    }
};
