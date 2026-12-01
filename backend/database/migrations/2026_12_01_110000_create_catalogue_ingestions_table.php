<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('catalogue_ingestions', function (Blueprint $table) {
            $table->id();
            $table->uuid('artist_mbid')->unique();
            $table->uuid('generation');
            $table->string('status', 20)->default('queued');
            $table->unsignedInteger('next_offset')->default(0);
            $table->unsignedInteger('total')->nullable();
            $table->unsignedInteger('imported')->default(0);
            $table->unsignedInteger('skipped')->default(0);
            $table->string('last_error')->nullable();
            $table->timestampsTz();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('catalogue_ingestions');
    }
};
