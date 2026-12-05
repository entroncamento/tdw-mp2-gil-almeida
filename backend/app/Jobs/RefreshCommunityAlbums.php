<?php

namespace App\Jobs;

use App\Services\Catalogue\CommunityAlbums;
use App\Services\MusicBrainz\MusicBrainzClient;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Cache;

class RefreshCommunityAlbums implements ShouldBeUnique, ShouldQueue
{
    use Queueable;

    public int $tries = 8;

    public int $uniqueFor = 900;

    public function handle(CommunityAlbums $catalogue, MusicBrainzClient $musicBrainz): void
    {
        $hint = $catalogue->refresh($musicBrainz);
        if ($hint === null || $this->attempts() >= $this->tries) {
            return;
        }

        $delay = max($hint, min(300, 15 * (2 ** ($this->attempts() - 1))));
        Cache::put(CommunityAlbums::REFRESH_GATE, true, now()->addSeconds(max(900, $delay + 120)));
        $this->release($delay);
    }
}
