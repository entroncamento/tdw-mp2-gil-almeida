<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

final class BackofficeController extends Controller
{
    public function index(Request $request)
    {
        $params = $request->validate(['q' => 'nullable|string|max:100', 'page' => 'sometimes|integer|min:1|max:1000000']);
        $term = ltrim(trim($params['q'] ?? ''), '@');
        $users = DB::table('users')->select('id', 'name', 'username', 'created_at')
            ->selectRaw("exists(select 1 from profile_badges b where b.user_id = users.id and b.badge = 'inner_sleeve') as inner_sleeve");
        if ($term !== '') {
            $users->where(function ($query) use ($term) {
                $query->whereRaw('strpos(lower(name), lower(?)) > 0', [$term])
                    ->orWhereRaw('strpos(lower(username), lower(?)) > 0', [$term]);
            });
        }
        return response()->json($users->orderBy('id')->paginate(25))->header('Cache-Control', 'private, no-store');
    }

    public function setInnerSleeve(Request $request, int $id)
    {
        $request->validate(['enabled' => 'required|boolean']);
        DB::transaction(function () use ($id, $request) {
            abort_unless(DB::table('users')->where('id', $id)->lockForUpdate()->first(['id']), 404);
            $award = ['user_id' => $id, 'badge' => 'inner_sleeve'];
            if ($request->boolean('enabled')) {
                DB::table('profile_badges')->insertOrIgnore($award);
            } else {
                DB::table('profile_badges')->where($award)->delete();
            }
        });
        return response()->noContent();
    }
}
