<?php

return [
    'ttl_seconds' => (int) env('CATALOGUE_SEARCH_TTL_SECONDS', 900),
    'retention_seconds' => (int) env('CATALOGUE_SEARCH_RETENTION_SECONDS', 604800),
];
