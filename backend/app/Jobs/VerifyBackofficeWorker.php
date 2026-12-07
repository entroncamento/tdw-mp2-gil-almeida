<?php

namespace App\Jobs;

use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Cache;

final class VerifyBackofficeWorker implements ShouldQueue
{
    use Queueable;

    public const COMPLETED = 'backoffice:catalogue-probe:completed';

    public function handle(): void
    {
        Cache::store('database')->put(self::COMPLETED, now()->toIso8601String(), now()->addDay());
    }
}
