<?php

namespace App\Http\Controllers;

use App\Jobs\VerifyBackofficeWorker;
use App\Models\User;
use App\Services\Catalogue\CatalogueService;
use App\Services\Library\PublicProfile;
use App\Services\MusicBrainz\MusicBrainzSearchClient;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;

final class BackofficeController extends Controller
{
    private function json(mixed $data): JsonResponse
    {
        return response()->json($data)->header('Cache-Control', 'private, no-store');
    }

    private function accounts(): Builder
    {
        return DB::table('users as account')
            ->select('account.id', 'account.name', 'account.username', 'account.avatar_preset', 'account.created_at', 'account.suspended_at')
            ->selectRaw('exists(select 1 from demo_seed_accounts d where d.user_id = account.id) as demo')
            ->selectRaw('exists('.PublicProfile::query()->whereColumn('users.id', 'account.id')->selectRaw('1')->toSql().') as visible',
                PublicProfile::query()->getBindings());
    }

    private function match(Builder $query, string $term, array $columns): void
    {
        if ($term !== '') {
            $query->where(function (Builder $filters) use ($term, $columns) {
                foreach ($columns as $column) {
                    $filters->orWhereRaw("strpos(lower($column::text), lower(?)) > 0", [$term]);
                }
            });
        }
    }

    private function paging(Request $request): void
    {
        $request->validate(['page' => 'sometimes|integer|min:1|max:1000000', 'q' => 'nullable|string|max:100']);
    }

    private function badges(array $ids)
    {
        return DB::table('profile_badges')->whereIn('user_id', $ids)->orderBy('badge')
            ->get(['user_id', 'badge', 'serial'])->groupBy('user_id');
    }

    private function audit(Request $request, string $action, string $target, ?string $url, ?string $reason = null): void
    {
        DB::table('backoffice_actions')->insert([
            'admin_id' => $request->user()->id, 'action' => $action, 'target' => $target,
            'target_url' => $url, 'reason' => $reason,
        ]);
    }

    public function overview(): JsonResponse
    {
        return $this->json([
            'users' => DB::table('users')->count(),
            'badges' => DB::table('profile_badges')->whereNotNull('user_id')->count(),
            'albums' => DB::table('albums')->count(),
            'comments' => DB::table('social_comments')->count(),
            'failed_imports' => DB::table('lastfm_imports')->where('status', 'failed')->count(),
            'recent' => $this->accounts()->orderByDesc('account.id')->limit(5)->get(),
            'activity' => DB::table('backoffice_actions')->orderByDesc('id')->limit(5)
                ->get(['action', 'target', 'target_url', 'created_at']),
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        $this->paging($request);
        $input = $request->validate([
            'filter' => 'nullable|in:demo,suspended,public,private',
            'badge' => 'nullable|in:first_pressing,owner,inner_sleeve',
            'sort' => 'nullable|in:newest,oldest,name',
        ]);
        $query = $this->accounts();
        $this->match($query, ltrim(trim($request->query('q', '')), '@'), ['account.name', 'account.username']);
        match ($input['filter'] ?? null) {
            'demo' => $query->whereIn('account.id', DB::table('demo_seed_accounts')->select('user_id')),
            'suspended' => $query->whereNotNull('account.suspended_at'),
            'public' => $query->whereIn('account.id', PublicProfile::query()->select('id')),
            'private' => $query->whereNotIn('account.id', PublicProfile::query()->select('id')),
            default => null,
        };
        if (isset($input['badge'])) {
            $query->whereIn('account.id', DB::table('profile_badges')->where('badge', $input['badge'])->select('user_id'));
        }
        match ($input['sort'] ?? 'newest') {
            'oldest' => $query->orderBy('account.created_at'),
            'name' => $query->orderByRaw('lower(account.name)'),
            default => $query->orderByDesc('account.created_at'),
        };
        $page = $query->orderBy('account.id')->paginate(25);
        $badges = $this->badges($page->pluck('id')->all());

        return $this->json($page->through(function ($user) use ($badges) {
            $user->badges = $badges->get($user->id, []);
            $user->inner_sleeve = collect($user->badges)->contains('badge', 'inner_sleeve');

            return $user;
        }));
    }

    public function user(int $id): JsonResponse
    {
        $account = $this->accounts()->where('account.id', $id)->first();
        abort_unless($account, 404);
        $account->badges = $this->badges([$id])->get($id, []);
        $account->bio = DB::table('liner_notes_profiles')->where('user_id', $id)->value('tagline');
        $account->suspension_reason = DB::table('users')->where('id', $id)->value('suspension_reason');
        $account->counts = [];
        foreach ([
            'copies' => ['collection_items', 'user_id'], 'ratings' => ['album_ratings', 'user_id'],
            'lists' => ['profile_album_lists', 'user_id'], 'favourites' => ['liner_notes_picks', 'user_id'],
            'listens' => ['listening_events', 'user_id'], 'scrobbles' => ['lastfm_scrobbles', 'user_id'],
            'comments' => ['social_comments', 'author_id'], 'sent' => ['recommendations', 'sender_id'],
            'received' => ['recommendations', 'recipient_id'],
        ] as $key => [$table, $owner]) {
            $account->counts[$key] = DB::table($table)->where($owner, $id)->count();
        }
        $account->counts['distinct_albums'] = DB::table('collection_items')->join('releases', 'releases.id', '=', 'collection_items.release_id')
            ->where('collection_items.user_id', $id)->distinct()->count('releases.album_id');
        $account->counts['friends'] = DB::table('friendships')->whereNotNull('accepted_at')
            ->where(fn (Builder $q) => $q->where('low_user_id', $id)->orWhere('high_user_id', $id))->count();

        return $this->json($account);
    }

    public function profile(Request $request, int $id): JsonResponse
    {
        $input = $request->validate([
            'name' => 'required|string|max:255', 'bio' => 'present|nullable|string|max:120|not_regex:/\x00/',
            'avatar' => 'present|nullable|in:vinyl,cassette,headphones,waveform,disc,equalizer',
        ]);
        DB::transaction(function () use ($request, $id, $input) {
            abort_unless(DB::table('users')->where('id', $id)->lockForUpdate()->first(), 404);
            DB::table('users')->where('id', $id)->update(['name' => $input['name'], 'avatar_preset' => $input['avatar']]);
            DB::table('liner_notes_profiles')->upsert([['user_id' => $id, 'tagline' => $input['bio']]], ['user_id'], ['tagline']);
            $this->audit($request, 'Profile updated', "User #$id", "/admin/users/$id");
        });

        return $this->json(['message' => 'Profile updated.']);
    }

    public function setInnerSleeve(Request $request, int $id): \Illuminate\Http\Response
    {
        $request->validate(['enabled' => 'required|boolean']);
        DB::transaction(function () use ($id, $request) {
            abort_unless(DB::table('users')->where('id', $id)->lockForUpdate()->first(), 404);
            $award = ['user_id' => $id, 'badge' => 'inner_sleeve'];
            $enabled = $request->boolean('enabled');
            $changed = $enabled ? DB::table('profile_badges')->insertOrIgnore($award) : DB::table('profile_badges')->where($award)->delete();
            if ($changed) {
                $this->audit($request, $enabled ? 'Inner Sleeve granted' : 'Inner Sleeve removed', "User #$id", "/admin/users/$id?tab=badges");
            }
        });

        return response()->noContent();
    }

    public function suspension(Request $request, int $id): JsonResponse
    {
        $input = $request->validate(['suspended' => 'required|boolean', 'reason' => 'required|string|max:500|not_regex:/\x00/']);
        $suspended = $request->boolean('suspended');
        abort_if($suspended && $request->user()->id === $id, 422, 'You cannot suspend your administrator account.');
        DB::transaction(function () use ($request, $id, $input, $suspended) {
            $account = User::whereKey($id)->lockForUpdate()->firstOrFail();
            if (($account->suspended_at !== null) === $suspended) {
                return;
            }
            $account->forceFill([
                'suspended_at' => $suspended ? now() : null, 'suspension_reason' => $suspended ? $input['reason'] : null,
                ...($suspended ? ['remember_token' => null] : []),
            ])->save();
            if ($suspended && config('session.driver') === 'database') {
                DB::connection(config('session.connection'))->table(config('session.table'))->where('user_id', $id)->delete();
            }
            $this->audit($request, $suspended ? 'Account suspended' : 'Account reactivated', "User #$id", "/admin/users/$id?tab=moderation", $input['reason']);
        });

        return $this->json(['message' => $suspended ? 'Account suspended.' : 'Account reactivated.']);
    }

    private function catalogueQuery(string $kind): Builder
    {
        return match ($kind) {
            'artists' => DB::table('artists')->select('id', 'musicbrainz_id', 'name as title', 'last_synced_at'),
            'albums' => DB::table('albums')->select('id', 'musicbrainz_id', 'title', 'first_release_date as date', 'last_synced_at'),
            'editions' => DB::table('releases as r')->join('albums as a', 'a.id', '=', 'r.album_id')
                ->select('r.id', 'r.musicbrainz_id', 'r.title', 'r.release_date as date', 'r.last_synced_at', 'a.title as album', 'a.musicbrainz_id as album_mbid')
                ->selectRaw("(select string_agg(distinct m.format, ' / ' order by m.format) from release_media m where m.release_id = r.id) as formats"),
        };
    }

    public function catalogue(Request $request): JsonResponse
    {
        $this->paging($request);
        $kind = $request->validate(['kind' => 'nullable|in:artists,albums,editions'])['kind'] ?? 'albums';
        $query = $this->catalogueQuery($kind);
        $columns = match ($kind) {
            'artists' => ['name', 'musicbrainz_id'], 'albums' => ['title', 'musicbrainz_id'],
            'editions' => ['r.title', 'r.musicbrainz_id', 'a.title'],
        };
        $this->match($query, trim($request->query('q', '')), $columns);

        return $this->json($query->orderBy($columns[0])->orderBy($kind === 'editions' ? 'r.id' : 'id')->paginate(25));
    }

    public function catalogueItem(string $kind, string $mbid): JsonResponse
    {
        $row = $this->catalogueQuery($kind)->where($kind === 'editions' ? 'r.musicbrainz_id' : 'musicbrainz_id', $mbid)->first();
        abort_unless($row, 404);

        return $this->json($row);
    }

    public function refreshCatalogue(Request $request, string $kind, string $mbid, CatalogueService $catalogue, MusicBrainzSearchClient $artists): JsonResponse
    {
        $this->catalogueItem($kind, $mbid);
        try {
            DB::transaction(function () use ($request, $kind, $mbid, $catalogue, $artists) {
                if ($kind === 'artists') {
                    $payload = $artists->artist($mbid);
                    DB::table('artists')->where('musicbrainz_id', $mbid)->update([
                        'name' => $payload['name'], 'sort_name' => $payload['sort-name'] ?? null, 'last_synced_at' => now(),
                    ]);
                } else {
                    if ($kind === 'albums') {
                        $catalogue->album($mbid, forceRefresh: true);
                    } else {
                        $catalogue->release($mbid, forceRefresh: true);
                    }
                }
                $this->audit($request, 'Catalogue refreshed', "$kind ? $mbid", "/admin/catalogue/$kind/$mbid");
            });
        } catch (\Illuminate\Http\Client\HttpClientException|\InvalidArgumentException|\RuntimeException $exception) {
            if ($exception instanceof \Illuminate\Database\QueryException) {
                throw $exception;
            }
            abort(503, 'MusicBrainz refresh unavailable. Existing catalogue data is still available.');
        }

        return $this->json(['message' => 'Catalogue record refreshed.']);
    }

    public function moderation(Request $request): JsonResponse
    {
        $this->paging($request);
        $input = $request->validate(['kind' => 'nullable|in:profiles,albums', 'author' => 'nullable|integer|min:1']);
        $query = DB::table('social_comments as c')->join('users as u', 'u.id', '=', 'c.author_id')
            ->leftJoin('users as p', 'p.id', '=', 'c.profile_id')->leftJoin('albums as a', 'a.id', '=', 'c.album_id')
            ->select('c.id', 'c.body', 'c.created_at', 'u.name as author', 'u.id as author_id', 'p.name as profile', 'p.username', 'a.title as album', 'a.musicbrainz_id');
        if (isset($input['kind'])) {
            $query->whereNotNull($input['kind'] === 'albums' ? 'c.album_id' : 'c.profile_id');
        }
        if (isset($input['author'])) {
            $query->where('c.author_id', $input['author']);
        }
        $this->match($query, trim($request->query('q', '')), ['c.body', 'u.name', 'p.name', 'a.title']);

        return $this->json($query->orderByDesc('c.id')->paginate(25));
    }

    public function removeComment(Request $request, int $id): JsonResponse
    {
        $input = $request->validate(['reason' => 'required|string|max:500|not_regex:/\x00/']);
        DB::transaction(function () use ($id, $input, $request) {
            $comment = DB::table('social_comments')->where('id', $id)->lockForUpdate()->first();
            abort_unless($comment, 404);
            $url = $comment->profile_id ? "/profiles/$comment->profile_id"
                : '/albums/'.DB::table('albums')->where('id', $comment->album_id)->value('musicbrainz_id');
            DB::table('social_comments')->where('id', $id)->delete();
            $this->audit($request, 'Comment removed', "Comment #$id", $url, $input['reason']);
        });

        return $this->json(['message' => 'Comment removed.']);
    }

    public function operations(Request $request): JsonResponse
    {
        $this->paging($request);
        $status = $request->validate(['status' => 'nullable|in:queued,processing,completed,failed'])['status'] ?? null;
        $query = DB::table('lastfm_imports as i')->join('users as u', 'u.id', '=', 'i.user_id')
            ->select('i.id', 'u.id as user_id', 'u.name', 'i.status', 'i.position', 'i.size', 'i.imported', 'i.skipped', 'i.rejected', 'i.finished_at')
            ->selectRaw("case when i.status = 'failed' then 'Import failed. The account holder can upload the same CSV again.' end as failure");
        $this->match($query, trim($request->query('q', '')), ['u.name', 'u.username']);
        if ($status) {
            $query->where('i.status', $status);
        }

        return $this->json([
            'imports' => $query->orderByDesc('i.id')->paginate(25),
            'queued' => DB::table('jobs')->where('queue', 'catalogue')->count(),
            'worker_checked_at' => Cache::store('database')->get(VerifyBackofficeWorker::COMPLETED),
        ]);
    }

    public function verifyWorker(Request $request): JsonResponse
    {
        DB::transaction(function () use ($request) {
            abort_unless(Cache::store('database')->add('backoffice:catalogue-probe:rate', 1, 30), 429, 'A probe was recently queued.');
            Queue::connection('database')->push(new VerifyBackofficeWorker, '', 'catalogue');
            $this->audit($request, 'Worker probe queued', 'Catalogue queue', '/admin/operations');
        });

        return $this->json(['message' => 'Probe queued. Refresh status to check for completion.']);
    }

    public function activity(Request $request): JsonResponse
    {
        $this->paging($request);
        $user = $request->validate(['user' => 'nullable|integer|min:1'])['user'] ?? null;
        $query = DB::table('backoffice_actions as a')->leftJoin('users as u', 'u.id', '=', 'a.admin_id')
            ->select('a.id', 'a.action', 'a.target', 'a.target_url', 'a.reason', 'a.created_at', 'u.name as admin');
        if ($user !== null) {
            $query->where('a.target', "User #$user");
        }
        $this->match($query, trim($request->query('q', '')), ['a.action', 'a.target', 'u.name']);

        return $this->json($query->orderByDesc('a.id')->paginate(25));
    }
}
