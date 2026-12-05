<?php

namespace App\Http\Controllers;

use App\Jobs\ProcessLastFmImport;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use RuntimeException;

final class LastFmImportController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        return $this->response($this->latest($request->user()->id));
    }

    public function store(Request $request): JsonResponse
    {
        $request->validate(['csv' => 'required|file|max:65536|extensions:csv']);
        $file = $request->file('csv');
        $user = $request->user()->id;
        $stream = fopen($file->getPathname(), 'rb');
        if ($stream === false) {
            throw new RuntimeException('Unable to open the uploaded CSV.');
        }

        try {
            $job = DB::transaction(function () use ($user, $file, $stream) {
                DB::table('users')->where('id', $user)->lockForUpdate()->first();
                $current = $this->latest($user);
                if ($current && in_array($current->status, ['queued', 'processing'], true)) {
                    return $current;
                }

                DB::table('lastfm_imports')->where('user_id', $user)->delete();
                $id = DB::table('lastfm_imports')->insertGetId([
                    'user_id' => $user,
                    'name' => mb_substr(mb_scrub($file->getClientOriginalName()), 0, 255),
                    'status' => 'queued',
                    'size' => $file->getSize(),
                ]);

                for ($sequence = 0; ! feof($stream); $sequence++) {
                    $bytes = fread($stream, 1024 * 1024);
                    if ($bytes === false) {
                        throw new RuntimeException('Unable to read the uploaded CSV.');
                    }
                    if ($bytes !== '') {
                        DB::table('lastfm_import_chunks')->insert([
                            'lastfm_import_id' => $id,
                            'sequence' => $sequence,
                            'contents' => base64_encode($bytes),
                        ]);
                    }
                }

                // The database queue and import use the same transaction in the production stack.
                Queue::connection('database')->push(new ProcessLastFmImport($id), '', 'catalogue');

                return $this->latest($user);
            });
        } finally {
            fclose($stream);
        }

        return $this->response($job, 202);
    }

    private function latest(int $user): ?object
    {
        return DB::table('lastfm_imports')->where('user_id', $user)->first([
            'id', 'name', 'status', 'size', 'position', 'imported', 'skipped', 'rejected', 'error', 'finished_at',
        ]);
    }

    private function response(?object $job, int $status = 200): JsonResponse
    {
        return response()->json(['data' => ['job' => $job]], $status)->header('Cache-Control', 'private, no-store');
    }
}
