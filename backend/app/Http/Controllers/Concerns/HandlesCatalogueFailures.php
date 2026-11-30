<?php

namespace App\Http\Controllers\Concerns;

use App\Services\MusicBrainz\MusicBrainzBusyException;
use App\Services\MusicBrainz\MusicBrainzTransport;
use Closure;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Http\Client\Response;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;

trait HandlesCatalogueFailures
{
    private function resolve(Closure $operation, bool $isDetail = false): JsonResponse
    {
        try {
            return $operation();
        } catch (MusicBrainzBusyException $exception) {
            Log::info('catalogue.busy', ['reason' => $exception->getMessage()]);

            return $this->unavailable();
        } catch (ConnectionException $exception) {
            Log::warning('catalogue.connection_failure');

            return $this->unavailable();
        } catch (RequestException $exception) {
            $status = $exception->response->status();

            if ($isDetail && $status === 404) {
                return $this->error('not_found', 'Catalogue entity not found.', 404);
            }

            if ($status === 429 || $status >= 500) {
                Log::warning('catalogue.upstream_unavailable', ['status' => $status]);

                return $this->unavailable($exception->response);
            }

            return $this->error('upstream_error', 'Catalogue provider request failed.', 502);
        } catch (ValidationException $exception) {
            // Client input was validated above; an importer rejected upstream data.
            report($exception);

            return $this->error('upstream_error', 'Catalogue provider returned invalid data.', 502);
        }
    }

    private function unavailable(?Response $upstream = null): JsonResponse
    {
        return $this->error('catalogue_unavailable', 'Catalogue temporarily unavailable.', 503)
            ->header('Retry-After', (string) app(MusicBrainzTransport::class)->retryAfterHint($upstream))
            ->header('Cache-Control', 'no-store');
    }

    private function error(string $code, string $message, int $status): JsonResponse
    {
        return response()->json(['error' => [
            'code' => $code,
            'message' => $message,
        ]], $status);
    }
}
