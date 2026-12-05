<?php

namespace App\Services\MusicBrainz;

class UpstreamDeadline
{
    private readonly float $endsAt;

    public function __construct(float $seconds)
    {
        $this->endsAt = hrtime(true) / 1e9 + $seconds;
    }

    public function timeout(float $maximum, float $wait = 0): float
    {
        $remaining = $this->endsAt - hrtime(true) / 1e9 - $wait;
        // Avoid passing a timeout that cURL could round down to unlimited.
        if ($remaining < 0.01) {
            throw new UpstreamDeadlineExceeded('The upstream request deadline was reached.');
        }

        return min($remaining, $maximum);
    }
}
