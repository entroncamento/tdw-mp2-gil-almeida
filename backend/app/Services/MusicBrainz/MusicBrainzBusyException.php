<?php

namespace App\Services\MusicBrainz;

use Illuminate\Http\Client\ConnectionException;

// A local, temporary rejection. No upstream HTTP request was necessary.
class MusicBrainzBusyException extends ConnectionException {}
