<?php

namespace App\Http\Controllers;

use App\Http\Resources\AlbumResource;
use App\Models\Album;
use App\Services\Archive\ScrobbleRow;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class ArchiveStudioController extends Controller
{
    private function json(mixed $data, int $status = 200): JsonResponse
    {
        return response()->json(['data' => $data], $status)->header('Cache-Control', 'private, no-store');
    }

    private function owned(Request $request, string $table)
    {
        return DB::table($table)->where('user_id', $request->user()->id);
    }

    private function paged(Request $request, $query): array
    {
        $offset = (int) ($request->validate(['offset' => 'sometimes|integer|min:0|max:100000'])['offset'] ?? 0);
        $total = (clone $query)->count();
        $items = $query->offset($offset)->limit(24)->get();
        $next = $offset + $items->count();

        return ['items' => $items, 'total' => $total, 'next_offset' => $next < $total && $next <= 100000 && $items->isNotEmpty() ? $next : null];
    }

    private function passportQuery(Request $request)
    {
        return DB::table('collection_items as c')->where('c.user_id', $request->user()->id)->join('releases as r', 'r.id', '=', 'c.release_id')->join('albums as a', 'a.id', '=', 'r.album_id')->select('c.id', 'c.acquired_on', 'c.notes', 'c.condition', 'c.spine_colour', 'c.purchase_cents', 'c.purchase_currency', 'c.purchase_source', 'a.title', 'a.musicbrainz_id as album_mbid', 'r.musicbrainz_id as edition_mbid', 'r.title as edition_title', 'r.release_date', 'r.country', 'r.barcode');
    }

    public function passports(Request $request): JsonResponse
    {
        return $this->json($this->paged($request, $this->passportQuery($request)->orderByDesc('c.id')));
    }

    public function passport(Request $request, string $item): JsonResponse
    {
        $row = $this->passportQuery($request)->where('c.id', $item)->first();
        abort_unless($row, 404);
        $history = DB::table('record_passport_history')->where('collection_item_id', $item)->orderByDesc('id')->limit(50)->get()->map(fn ($entry) => ['id' => $entry->id, 'date' => $entry->created_at, 'changes' => json_decode($entry->changes, true, flags: JSON_THROW_ON_ERROR)]);

        return $this->json(['copy' => $row, 'history' => $history]);
    }

    public function updatePassport(Request $request, string $item): JsonResponse
    {
        $fields = $request->validate([
            'acquired_on' => 'present|nullable|date_format:Y-m-d|before_or_equal:today',
            'notes' => 'present|nullable|string|max:2000',
            'condition' => 'present|nullable|in:M,NM,VG+,VG,G+,G,F,P',
            'spine_colour' => 'present|nullable|in:black,grey,white,brown,red,orange,yellow,green,blue,purple,pink',
            'purchase_cents' => 'present|nullable|integer|min:0|max:100000000',
            'purchase_currency' => 'present|nullable|required_with:purchase_cents|in:EUR,USD,GBP',
            'purchase_source' => 'present|nullable|string|max:160',
        ]);
        if ($fields['purchase_cents'] === null) {
            $fields['purchase_currency'] = null;
        } else {
            $fields['purchase_cents'] = (int) $fields['purchase_cents'];
        }
        DB::transaction(function () use ($request, $item, $fields) {
            $current = $this->owned($request, 'collection_items')->where('id', $item)->lockForUpdate()->first();
            abort_unless($current, 404);
            $changes = [];
            foreach ($fields as $field => $value) {
                $before = $current->$field;
                if ($field === 'purchase_cents' && $before !== null) {
                    $before = (int) $before;
                }
                if ($before !== $value) {
                    $changes[$field] = ['before' => $before, 'after' => $value];
                }
            }
            if ($changes) {
                $this->owned($request, 'collection_items')->where('id', $item)->update($fields + ['updated_at' => now()]);
                DB::table('record_passport_history')->insert(['collection_item_id' => $item, 'changes' => json_encode($changes, JSON_THROW_ON_ERROR), 'created_at' => now()]);
            }
        });

        return $this->passport($request, $item);
    }

    public function sessionRecords(Request $request): JsonResponse
    {
        $input = $request->validate(['q' => 'nullable|string|max:120']);
        $q = trim($input['q'] ?? '');
        $query = Album::query()->with('artists')->orderBy('title')->orderBy('id');
        if ($q !== '') {
            $literal = '%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($q)).'%';
            $query->where(fn ($builder) => $builder->whereRaw("lower(title) LIKE ? ESCAPE '!'", [$literal])->orWhereHas('artists', fn ($artist) => $artist->whereRaw("lower(artists.name) LIKE ? ESCAPE '!'", [$literal])));
        }
        $page = $this->paged($request, $query);
        $page['items'] = AlbumResource::collection($page['items'])->resolve($request);

        return $this->json($page);
    }

    public function sessions(Request $request): JsonResponse
    {
        $page = $this->paged($request, $this->owned($request, 'listening_sessions')->orderByDesc('id'));
        $records = DB::table('listening_session_albums as s')->join('albums as a', 'a.id', '=', 's.album_id')->whereIn('s.listening_session_id', $page['items']->pluck('id'))->orderBy('s.position')->select('s.listening_session_id', 'a.title', 'a.musicbrainz_id as mbid')->get()->groupBy('listening_session_id');
        $page['items'] = $page['items']->map(fn ($row) => (array) $row + ['records' => $records->get($row->id, collect())->map(fn ($record) => ['title' => $record->title, 'mbid' => $record->mbid])->values()]);

        return $this->json($page);
    }

    public function createSession(Request $request): JsonResponse
    {
        $input = $request->validate(['title' => 'required|string|max:120', 'notes' => 'nullable|string|max:2000', 'albums' => 'required|array|min:1|max:30', 'albums.*' => 'required|uuid|distinct:ignore_case']);
        $ids = array_map('strtolower', $input['albums']);
        $albums = Album::whereIn('musicbrainz_id', $ids)->pluck('id', 'musicbrainz_id');
        if ($albums->count() !== count($ids)) {
            throw ValidationException::withMessages(['albums' => 'Select records already indexed in the catalogue.']);
        }
        $id = DB::transaction(function () use ($request, $input, $ids, $albums) {
            $id = DB::table('listening_sessions')->insertGetId(['user_id' => $request->user()->id, 'title' => $input['title'], 'notes' => $input['notes'] ?? null, 'created_at' => now(), 'updated_at' => now()]);
            foreach ($ids as $position => $mbid) {
                DB::table('listening_session_albums')->insert(['listening_session_id' => $id, 'album_id' => $albums[$mbid], 'position' => $position + 1]);
            }

            return $id;
        });

        return $this->json(['id' => $id], 201);
    }

    public function completeSession(Request $request, string $session): JsonResponse
    {
        $date = DB::transaction(function () use ($request, $session) {
            $row = $this->owned($request, 'listening_sessions')->where('id', $session)->lockForUpdate()->first();
            abort_unless($row, 404);
            if ($row->completed_at !== null) {
                return Carbon::parse($row->completed_at)->utc()->toIso8601String();
            }
            $date = now('UTC');
            $albums = DB::table('listening_session_albums')->where('listening_session_id', $session)->orderBy('position')->pluck('album_id');
            foreach ($albums as $album) {
                $request->user()->listeningEvents()->create(['album_id' => $album, 'listened_at' => $date]);
            }
            $this->owned($request, 'listening_sessions')->where('id', $session)->update(['completed_at' => $date, 'updated_at' => $date]);

            return $date->toIso8601String();
        });

        return $this->json(['completed_at' => $date]);
    }

    public function deleteSession(Request $request, string $session): JsonResponse
    {
        DB::transaction(function () use ($request, $session) {
            $row = $this->owned($request, 'listening_sessions')->where('id', $session)->lockForUpdate()->first();
            abort_unless($row, 404);
            abort_if($row->completed_at !== null, 409, 'Completed sessions are part of your history.');
            $this->owned($request, 'listening_sessions')->where('id', $session)->delete();
        });

        return $this->json(['deleted' => true]);
    }

    private function ranked($query, string $label, string $count = 'count(*)', int $limit = 12)
    {
        return $query->selectRaw("$label AS label, $count AS count")->groupByRaw($label)->orderByDesc('count')->orderBy('label')->limit($limit)->get();
    }

    public function maps(Request $request): JsonResponse
    {
        $input = $request->validate(['artist' => 'nullable|uuid', 'genre' => 'nullable|string|max:255', 'decade' => 'nullable|regex:/^[0-9]{3}0$/']);
        $albums = DB::table('albums as a');
        if (! empty($input['artist'])) {
            $albums->whereExists(fn ($q) => $q->from('album_artists as aa')->join('artists as ar', 'ar.id', '=', 'aa.artist_id')->whereColumn('aa.album_id', 'a.id')->where('ar.musicbrainz_id', $input['artist']));
        }
        if (! empty($input['genre'])) {
            $albums->whereExists(fn ($q) => $q->from('album_genres as ag')->join('genres as g', 'g.id', '=', 'ag.genre_id')->whereColumn('ag.album_id', 'a.id')->where('g.name', $input['genre']));
        }
        $decade = "left(a.first_release_date, 3) || '0'";
        if (! empty($input['decade'])) {
            $albums->whereRaw("($decade) = ?", [$input['decade']]);
        }
        $artists = (clone $albums)->join('album_artists as aa', 'aa.album_id', '=', 'a.id')->join('artists as ar', 'ar.id', '=', 'aa.artist_id')->selectRaw('ar.name AS label, ar.musicbrainz_id AS mbid, count(distinct a.id) AS count')->groupBy('ar.id', 'ar.name', 'ar.musicbrainz_id')->orderByDesc('count')->orderBy('ar.id')->limit(12)->get();
        $genres = $this->ranked((clone $albums)->join('album_genres as ag', 'ag.album_id', '=', 'a.id')->join('genres as g', 'g.id', '=', 'ag.genre_id'), 'g.name', 'count(distinct a.id)');
        $decades = $this->ranked((clone $albums)->whereRaw("a.first_release_date ~ '^[0-9]{4}'"), $decade, 'count(*)', 30);
        $related = collect();
        if (! empty($input['artist'])) {
            $sharedGenres = (clone $albums)->join('album_genres as ag', 'ag.album_id', '=', 'a.id')->select('ag.genre_id')->distinct();
            $related = DB::table('album_genres as ag')->join('album_artists as aa', 'aa.album_id', '=', 'ag.album_id')->join('artists as ar', 'ar.id', '=', 'aa.artist_id')->whereIn('ag.genre_id', $sharedGenres)->where('ar.musicbrainz_id', '!=', $input['artist'])->selectRaw('ar.name AS label, ar.musicbrainz_id AS mbid, count(distinct ag.genre_id) AS count')->groupBy('ar.id', 'ar.name', 'ar.musicbrainz_id')->orderByDesc('count')->orderBy('ar.id')->limit(12)->get();
        }
        $records = Album::with('artists')->whereIn('id', (clone $albums)->select('a.id'))->orderBy('first_release_date')->orderBy('id')->limit(24)->get();

        return $this->json(['total' => $albums->count(), 'artists' => $artists, 'genres' => $genres, 'decades' => $decades, 'related' => $related, 'records' => AlbumResource::collection($records)->resolve($request)]);
    }

    private function range($query, string $column, string $from, string $to)
    {
        return $query->where($column, '>=', $from)->where($column, '<', $to);
    }

    public function challenges(Request $request): JsonResponse
    {
        $page = $this->paged($request, $this->owned($request, 'listening_challenges')->orderByDesc('id'));
        $page['items'] = $page['items']->map(function ($row) use ($request) {
            $start = Carbon::parse($row->starts_on, 'UTC')->startOfDay()->toIso8601String();
            $end = Carbon::parse($row->ends_on, 'UTC')->addDay()->startOfDay()->toIso8601String();
            $events = $this->range($this->owned($request, 'listening_events'), 'listened_at', $start, $end);
            $albums = DB::table('albums as a')->whereIn('a.id', (clone $events)->select('album_id'));
            $progress = match ($row->metric) {
                'albums' => $albums->count(),
                'artists' => (clone $albums)->join('album_artists as aa', 'aa.album_id', '=', 'a.id')->distinct()->count('aa.artist_id'),
                'decades' => (clone $albums)->whereRaw("a.first_release_date ~ '^[0-9]{4}'")->selectRaw('left(a.first_release_date, 3)')->distinct()->get()->count(),
                'scrobbles' => $this->range($this->owned($request, 'lastfm_scrobbles'), 'played_at', $start, $end)->count(),
            };

            return (array) $row + ['progress' => $progress];
        });

        return $this->json($page);
    }

    public function createChallenge(Request $request): JsonResponse
    {
        $input = $request->validate(['title' => 'required|string|max:120', 'metric' => 'required|in:albums,artists,decades,scrobbles', 'target' => 'required|integer|min:1|max:1000000', 'starts_on' => 'required|date_format:Y-m-d|after_or_equal:1900-01-01|before_or_equal:2100-12-31', 'ends_on' => 'required|date_format:Y-m-d|after_or_equal:starts_on|before_or_equal:2100-12-31']);
        if (Carbon::parse($input['starts_on'])->diffInDays(Carbon::parse($input['ends_on'])) > 3660) {
            throw ValidationException::withMessages(['ends_on' => 'Challenge duration must not exceed ten years.']);
        }
        $id = DB::table('listening_challenges')->insertGetId($input + ['user_id' => $request->user()->id, 'created_at' => now(), 'updated_at' => now()]);

        return $this->json(['id' => $id], 201);
    }

    public function deleteChallenge(Request $request, string $challenge): JsonResponse
    {
        abort_unless($this->owned($request, 'listening_challenges')->where('id', $challenge)->delete(), 404);

        return $this->json(['deleted' => true]);
    }

    public function importScrobbles(Request $request): JsonResponse
    {
        $input = $request->validate(['records' => 'required|array|min:1|max:200', 'records.*.artist' => 'required|string|max:512', 'records.*.track' => 'required|string|max:512', 'records.*.album' => 'nullable|string|max:512', 'records.*.uts' => 'required|integer|min:1|max:'.now()->addMinutes(5)->timestamp]);
        $rows = [];
        $latest = now()->addMinutes(5)->timestamp;
        foreach ($input['records'] as $record) {
            $row = ScrobbleRow::make($request->user()->id, $record, $latest);
            if ($row === null) {
                throw ValidationException::withMessages(['records' => 'Invalid artist, track or timestamp.']);
            }
            $rows[] = $row;
        }
        $inserted = DB::transaction(fn () => DB::table('lastfm_scrobbles')->insertOrIgnore($rows));

        return $this->json(['imported' => $inserted, 'skipped' => count($rows) - $inserted]);
    }

    private function scrobbleStats($query): array
    {
        return ['count' => (clone $query)->count(), 'artists' => (clone $query)->selectRaw('min(artist) AS label, count(*) AS count')->groupByRaw('lower(artist)')->orderByDesc('count')->orderBy('label')->limit(12)->get(), 'tracks' => $this->ranked(clone $query, "artist || ' — ' || track"), 'albums' => $this->ranked((clone $query)->whereNotNull('album'), "artist || ' — ' || album")];
    }

    public function scrobbles(Request $request): JsonResponse
    {
        $query = $this->owned($request, 'lastfm_scrobbles');
        $start = now('UTC')->startOfMonth()->subMonths(11);
        $counts = (clone $query)->where('played_at', '>=', $start)->where('played_at', '<', $start->copy()->addMonths(12))->selectRaw("to_char(played_at AT TIME ZONE 'UTC', 'YYYY-MM') AS label, count(*) AS count")->groupBy('label')->pluck('count', 'label');
        $trend = [];
        for ($i = 0; $i < 12; $i++) {
            $month = $start->copy()->addMonths($i)->format('Y-m');
            $trend[] = ['label' => $month, 'count' => (int) ($counts[$month] ?? 0)];
        }

        return $this->json($this->scrobbleStats($query) + ['trend' => $trend]);
    }

    public function clearScrobbles(Request $request): JsonResponse
    {
        $deleted = DB::transaction(function () use ($request) {
            DB::table('users')->where('id', $request->user()->id)->lockForUpdate()->first();
            if ($this->owned($request, 'lastfm_imports')->whereIn('status', ['queued', 'processing'])->exists()) {
                throw ValidationException::withMessages(['import' => 'Wait until the current import finishes.']);
            }

            return $this->owned($request, 'lastfm_scrobbles')->delete();
        });

        return $this->json(['deleted' => $deleted]);
    }

    public function yearbook(Request $request): JsonResponse
    {
        $year = (int) ($request->validate(['year' => 'sometimes|integer|min:1900|max:'.now('UTC')->year])['year'] ?? now('UTC')->year);
        $start = Carbon::create($year, 1, 1, 0, 0, 0, 'UTC');
        $end = $start->copy()->addYear();
        $events = $this->range(DB::table('listening_events as e')->where('e.user_id', $request->user()->id), 'e.listened_at', $start->toIso8601String(), $end->toIso8601String());
        $scrobbles = $this->range($this->owned($request, 'lastfm_scrobbles'), 'played_at', $start->toIso8601String(), $end->toIso8601String());
        $counts = (clone $events)->selectRaw("extract(month from e.listened_at AT TIME ZONE 'UTC')::int AS month, count(*) AS count")->groupBy('month')->pluck('count', 'month');
        $tracks = (clone $scrobbles)->selectRaw("extract(month from played_at AT TIME ZONE 'UTC')::int AS month, count(*) AS count")->groupBy('month')->pluck('count', 'month');
        $months = [];
        for ($i = 1; $i <= 12; $i++) {
            $months[] = ['month' => $i, 'listens' => (int) ($counts[$i] ?? 0), 'scrobbles' => (int) ($tracks[$i] ?? 0)];
        }
        $top = (clone $events)->join('albums as a', 'a.id', '=', 'e.album_id')->selectRaw('a.title AS label, a.musicbrainz_id AS mbid, count(*) AS count')->groupBy('a.id', 'a.title', 'a.musicbrainz_id')->orderByDesc('count')->orderBy('a.id')->limit(12)->get();
        $artists = $this->ranked((clone $events)->join('album_artists as aa', 'aa.album_id', '=', 'e.album_id')->join('artists as ar', 'ar.id', '=', 'aa.artist_id'), 'ar.name', 'count(distinct e.id)');
        $genres = $this->ranked((clone $events)->join('album_genres as ag', 'ag.album_id', '=', 'e.album_id')->join('genres as g', 'g.id', '=', 'ag.genre_id'), 'g.name', 'count(distinct e.id)');

        return $this->json(['year' => $year, 'listens' => (clone $events)->count(), 'unique_albums' => (clone $events)->distinct()->count('e.album_id'), 'months' => $months, 'albums' => $top, 'artists' => $artists, 'genres' => $genres, 'decades' => ArchiveController::listeningDecades($events), 'imported' => $this->scrobbleStats($scrobbles)]);
    }
}
