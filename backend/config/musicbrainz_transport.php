<?php

return [
    'enabled' => env('MUSICBRAINZ_RESILIENCE_ENABLED', true),
    'interval_ms' => 1100,
    'backoff_ms' => 2000,
    'max_wait_ms' => 2500,
];
