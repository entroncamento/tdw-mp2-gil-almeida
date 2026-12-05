import { LibraryError } from "../library/libraryApi";
import { csvScrobbles, type Scrobble } from "./studioPresentation";

export type ImportProgress = { imported: number; skipped: number; rejected: number };
const batchSize = 200;
// This limiter is shared with other writes. Stay below its 30/minute limit.
const spacing = 2200;

function wait(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    function cancel() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener("abort", cancel, { once: true });
  });
}

export async function runScrobbleImport(
  file: Blob,
  send: (rows: Scrobble[], signal: AbortSignal) => Promise<{ imported: number; skipped: number }>,
  signal: AbortSignal,
  report: (progress: ImportProgress, retrySeconds?: number) => void,
  checkpoint?: { progress: ImportProgress; save: (progress: ImportProgress) => Promise<void> },
) {
  const progress = { ...(checkpoint?.progress ?? { imported: 0, skipped: 0, rejected: 0 }) };
  const confirmed = progress.imported + progress.skipped + progress.rejected;
  const text = await file.text();
  let batch: Scrobble[] = [];
  let nextRequest = 0;
  let scanned = 0;
  let rejected = 0;
  async function commit() {
    progress.rejected += rejected;
    rejected = 0;
    await checkpoint?.save({ ...progress });
    report({ ...progress });
  }
  async function flush() {
    for (let retries = 0; ; retries++) {
      await wait(Math.max(0, nextRequest - Date.now()), signal);
      signal.throwIfAborted();
      nextRequest = Date.now() + spacing;
      try {
        const { imported, skipped } = await send(batch, signal);
        if (!Number.isSafeInteger(imported) || !Number.isSafeInteger(skipped) || imported < 0 || skipped < 0 || imported + skipped !== batch.length) {
          throw new Error("The server did not confirm the whole batch.");
        }
        progress.imported += imported;
        progress.skipped += skipped;
        await commit();
        batch = [];
        return;
      } catch (error) {
        if (!(error instanceof LibraryError) || error.status !== 429 || retries === 3) throw error;
        const seconds = Math.max(1, error.retryAfterSeconds ?? 60);
        nextRequest = Math.max(nextRequest, Date.now() + seconds * 1000);
        report({ ...progress }, seconds);
      }
    }
  }
  for (const row of csvScrobbles(text)) {
    signal.throwIfAborted();
    scanned++;
    if (scanned <= confirmed) {
      if (scanned % 10000 === 0) await wait(0, signal);
      continue;
    }
    if (row) batch.push(row);
    else rejected++;
    if (batch.length === batchSize) await flush();
    else if (scanned % batchSize === 0) {
      if (!batch.length && rejected) await commit();
      await wait(0, signal);
    }
  }
  if (!scanned) throw new Error("The CSV contains no scrobbles.");
  if (batch.length) await flush();
  else if (rejected) await commit();
  report({ ...progress });
}
