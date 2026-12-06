<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        DB::table('users')->whereNull('public_profile')->update(['public_profile' => true]);
    }

    public function down(): void
    {
        // Keep visibility choices made after the backfill. The original NULLs cannot be recovered safely.
    }
};
