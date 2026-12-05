<?php

namespace App\Services\Library;

use Closure;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class IdempotentCreation
{
    public function run(Request $request, string $operation, array $input, HasMany $records, Closure $create, Closure $respond): JsonResponse
    {
        $key = $request->header('Idempotency-Key');
        if ($key === null) {
            return $respond($create());
        }
        if (! is_string($key) || ! Str::isUuid($key)) {
            return $this->error('invalid_idempotency_key', 'The idempotency key must be a UUID.', 422);
        }

        $attempt = ['user_id' => $request->user()->id, 'operation' => $operation, 'key' => strtolower($key)];
        $fingerprint = hash('sha256', json_encode($input, JSON_THROW_ON_ERROR));

        return DB::transaction(function () use ($attempt, $fingerprint, $records, $create, $respond) {
            $attempts = DB::table('library_creation_attempts');
            // PostgreSQL waits for a concurrent insert of the same key to commit or roll back.
            if ($attempts->insertOrIgnore($attempt + ['fingerprint' => $fingerprint])) {
                $resource = $create();
                $attempts->where($attempt)->update(['resource_id' => $resource->getKey()]);

                return $respond($resource);
            }

            $previous = $attempts->where($attempt)->first();
            if (! hash_equals($previous->fingerprint, $fingerprint)) {
                return $this->error('idempotency_conflict', 'This idempotency key was already used with different data.', 409);
            }
            $resource = $records->find($previous->resource_id);
            if ($resource === null) {
                return $this->error('idempotency_resource_removed', 'The resource created by this request was removed.', 410);
            }

            return $respond($resource)->header('Idempotency-Replayed', 'true');
        });
    }

    private function error(string $code, string $message, int $status): JsonResponse
    {
        return response()->json(['error' => compact('code', 'message')], $status)->header('Cache-Control', 'no-store');
    }
}
