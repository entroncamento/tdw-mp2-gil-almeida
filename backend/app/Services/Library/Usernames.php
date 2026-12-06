<?php

namespace App\Services\Library;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Usernames
{
    // Hold this lock through the write. Independent bases can produce the same suffix.
    public static function lock(): void
    {
        DB::select('SELECT pg_advisory_xact_lock(678453, 1)');
    }

    public static function availableFor(string $name): string
    {
        $base = trim(preg_replace('/[^a-z0-9]+/', '_', strtolower(Str::ascii($name))), '_');
        $base = match (true) {
            $base === '' => 'listener',
            strlen($base) < 3 => 'user_'.$base,
            default => $base,
        };

        for ($number = 1; ; $number++) {
            $suffix = $number === 1 ? '' : '_'.$number;
            $candidate = rtrim(substr($base, 0, 30 - strlen($suffix)), '_').$suffix;
            if (! DB::table('users')->whereRaw('lower(username) = ?', [$candidate])->exists()) {
                return $candidate;
            }
        }
    }
}
