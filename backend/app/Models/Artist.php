<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

class Artist extends Model
{
    use HasFactory;

    protected $fillable = [
        'musicbrainz_id',
        'name',
        'sort_name',
        'last_synced_at',
    ];

    protected function casts(): array
    {
        return [
            'last_synced_at' => 'datetime',
        ];
    }

    public function albums(): BelongsToMany
    {
        return $this->belongsToMany(
            Album::class,
            'album_artists'
        )->withPivot([
            'position',
            'credited_name',
            'join_phrase',
        ]);
    }
}
