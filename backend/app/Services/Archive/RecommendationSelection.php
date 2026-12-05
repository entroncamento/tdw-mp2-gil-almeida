<?php

namespace App\Services\Archive;

use App\Models\Album;
use Illuminate\Support\Facades\Cache;

class RecommendationSelection
{
    public const TARGET = 6;

    public const EXCLUDED_TYPES = ['compilation', 'live', 'remix', 'demo', 'interview', 'audiobook', 'dj-mix', 'mixtape/street'];

    private const HISTORY_SECONDS = 86400;

    public static function identity(string $value): string
    {
        return preg_replace('/[^\pL\pN]+/u', '', mb_strtolower($value)) ?? '';
    }

    public function local(Album $album): array
    {
        $lead = $album->artists->first();

        return [
            'mbid' => $album->musicbrainz_id,
            'title' => $album->title,
            'artist' => $album->artists->map(fn ($artist) => $artist->pivot->credited_name.$artist->pivot->join_phrase)->implode(''),
            'lead_name' => $lead?->name,
            'lead_mbid' => $lead?->musicbrainz_id,
            'year' => $this->year($album->first_release_date),
            'genres' => $album->genres->filter(fn ($genre) => $genre->pivot->vote_count > 0)->pluck('name')->values()->all(),
            'tags' => [],
            'primary' => $album->primary_type,
            'secondary' => $album->secondary_types ?? [],
        ];
    }

    public function remote(array $group): array
    {
        $credits = collect((array) ($group['artist-credit'] ?? []))->filter(fn ($credit) => is_array($credit))->values();
        $lead = $credits->first() ?? [];
        $artist = $credits->map(fn ($credit) => $this->text($credit['name'] ?? $credit['artist']['name'] ?? null)
            .$this->text($credit['joinphrase'] ?? null))->implode('');

        return [
            'mbid' => strtolower($group['id']),
            'title' => $group['title'],
            'artist' => $artist,
            'lead_name' => $this->text($lead['artist']['name'] ?? $lead['name'] ?? null),
            'lead_mbid' => $this->text($lead['artist']['id'] ?? null),
            'year' => $this->year($group['first-release-date'] ?? null),
            'genres' => $this->labels($group['genres'] ?? []),
            'tags' => $this->labels($group['tags'] ?? []),
            'primary' => $this->text($group['primary-type'] ?? null) ?: 'Album',
            'secondary' => (array) ($group['secondary-types'] ?? []),
        ];
    }

    public function eligible(array $candidate, string $kind, string $value, ?array $local = null): ?array
    {
        if (self::identity($candidate['title']) === '' || self::identity($candidate['artist']) === '') {
            return null;
        }

        foreach (array_filter([$candidate, $local]) as $record) {
            $secondary = array_map(fn ($type) => mb_strtolower(trim($this->text($type))), $record['secondary']);
            if (mb_strtolower(trim($record['primary'] ?? '')) !== 'album' || array_intersect(self::EXCLUDED_TYPES, $secondary)) {
                return null;
            }
        }

        $year = $local['year'] ?? $candidate['year'];
        $genres = ($local['genres'] ?? []) ?: $candidate['genres'];
        $genreMatch = null;
        if ($kind === 'decade') {
            $start = (int) $value;
            if ($year === null || $year < $start || $year > $start + 9) {
                return null;
            }
            if ($candidate['year'] !== null && ($candidate['year'] < $start || $candidate['year'] > $start + 9)) {
                return null;
            }
        } else {
            foreach (array_filter([$candidate['genres'], $local['genres'] ?? []]) as $knownGenres) {
                if (! $this->matchesGenre($knownGenres, $value)) {
                    return null;
                }
            }
            $evidence = $genres ?: $candidate['tags'];
            $confirmed = $this->matchesGenre($evidence, $value);
            $genreMatch = $confirmed ? 'confirmed' : 'unknown';
            if ($confirmed && $genres === []) {
                $genres = [$value];
            }
        }

        return [
            ...$candidate,
            'year' => $year,
            'genres' => array_slice($genres, 0, 6),
            'genre_match' => $genreMatch,
            'lead_name' => ($local['lead_name'] ?? null) ?: $candidate['lead_name'],
            'lead_mbid' => ($local['lead_mbid'] ?? null) ?: $candidate['lead_mbid'],
        ];
    }

    public function select(array $candidates, array $recent, bool $fillRepeats = true): array
    {
        // Stable ordering retains the proposal/catalogue order inside each priority.
        usort($candidates, fn ($a, $b) => [$a['genre_match'] === 'unknown', isset($recent[$a['mbid']])]
            <=> [$b['genre_match'] === 'unknown', isset($recent[$b['mbid']])]);
        $artists = $selected = $repeats = [];
        foreach ($candidates as $candidate) {
            $name = self::identity($candidate['lead_name'] ?: $candidate['artist']);
            $keys = ['name:'.$name];
            if ($candidate['lead_mbid']) {
                $keys[] = 'mbid:'.$candidate['lead_mbid'];
            }
            if (array_intersect_key($artists, array_flip($keys))) {
                $repeats[] = $candidate;

                continue;
            }
            $selected[] = $candidate;
            $artists += array_fill_keys($keys, true);
            if (count($selected) === self::TARGET) {
                return $selected;
            }
        }

        return $fillRepeats ? array_slice([...$selected, ...$repeats], 0, self::TARGET) : $selected;
    }

    public function hasPreferredResults(array $candidates, array $recent): bool
    {
        $preferred = array_filter($candidates, fn ($candidate) => $candidate['genre_match'] !== 'unknown'
            && ! isset($recent[$candidate['mbid']]));

        return count($this->select(array_values($preferred), [], fillRepeats: false)) === self::TARGET;
    }

    public function recent(int $user, string $category): array
    {
        $recent = [];
        foreach ($this->history($user) as $key => $entry) {
            if ($key !== $category) {
                $recent += array_fill_keys($entry['mbids'], true);
            }
        }

        return $recent;
    }

    public function selectAndRecord(int $user, string $category, array $candidates): array
    {
        $key = 'archive:recommendation-history:v1:'.$user;
        $lock = Cache::lock($key.':update', 5);
        if (! $lock->get()) {
            return $this->select($candidates, $this->recent($user, $category));
        }
        try {
            $selected = $this->select($candidates, $this->recent($user, $category));
            if ($selected !== []) {
                $history = $this->history($user);
                $mbids = array_column($selected, 'mbid');
                $history[$category] = ['at' => now()->timestamp, 'mbids' => $mbids];
                uasort($history, fn ($a, $b) => $b['at'] <=> $a['at']);
                Cache::put($key, array_slice($history, 0, 24, true), self::HISTORY_SECONDS);
            }

            return $selected;
        } finally {
            $lock->release();
        }
    }

    private function history(int $user): array
    {
        $cutoff = now()->timestamp - self::HISTORY_SECONDS;

        return array_filter(Cache::get('archive:recommendation-history:v1:'.$user, []), fn ($entry) => $entry['at'] > $cutoff);
    }

    private function year(mixed $date): ?int
    {
        return is_string($date) && preg_match('/^\d{4}/', $date) ? (int) substr($date, 0, 4) : null;
    }

    private function text(mixed $value): string
    {
        return is_string($value) ? $value : '';
    }

    private function labels(mixed $values): array
    {
        return collect((array) $values)->filter(fn ($entry) => is_array($entry))
            ->filter(fn ($entry) => is_string($entry['name'] ?? null) && trim($entry['name']) !== '' && ($entry['count'] ?? 1) > 0)
            ->pluck('name')->unique()->values()->all();
    }

    private function matchesGenre(array $labels, string $value): bool
    {
        return in_array($value, array_map(fn ($label) => mb_strtolower(trim($label)), $labels), true);
    }
}
