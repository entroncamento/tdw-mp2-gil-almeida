<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('lastfm_imports', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->unique()->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->string('status');
            $table->unsignedBigInteger('size');
            $table->unsignedBigInteger('position')->default(0);
            $table->unsignedInteger('imported')->default(0);
            $table->unsignedInteger('skipped')->default(0);
            $table->unsignedInteger('rejected')->default(0);
            $table->string('error')->nullable();
            $table->timestampTz('finished_at')->nullable();
        });

        Schema::create('lastfm_import_chunks', function (Blueprint $table) {
            $table->foreignId('lastfm_import_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('sequence');
            $table->text('contents');
            $table->primary(['lastfm_import_id', 'sequence']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('lastfm_import_chunks');
        Schema::dropIfExists('lastfm_imports');
    }
};
