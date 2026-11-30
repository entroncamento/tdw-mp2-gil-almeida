<?php

return [
    // The React SPA uses same-origin requests via Vite or Nginx.
    // Keep anonymous catalogue reads available to cross-origin clients.
    'paths' => ['api/v1/catalogue/*'],

    'allowed_methods' => ['GET'],
    'allowed_origins' => ['*'],
    'allowed_origins_patterns' => [],
    'allowed_headers' => ['*'],
    'exposed_headers' => [],
    'max_age' => 0,
    'supports_credentials' => false,
];
