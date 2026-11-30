<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Read model for a composite-key association; writes use MetadataSynchronizer. */
class ReleaseLabel extends Model
{
    protected $table = 'release_labels';

    protected $primaryKey = null;

    public $incrementing = false;

    public $timestamps = false;

    public function label(): BelongsTo
    {
        return $this->belongsTo(Label::class);
    }
}
