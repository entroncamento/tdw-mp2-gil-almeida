<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('library_creation_attempts', function (Blueprint $table) {
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('operation', 20);
            $table->uuid('key');
            $table->char('fingerprint', 64);
            // A completed attempt survives deletion of its original resource.
            $table->unsignedBigInteger('resource_id')->nullable();
            $table->timestampTz('created_at')->useCurrent();
            $table->primary(['user_id', 'operation', 'key']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('library_creation_attempts');
    }
};
