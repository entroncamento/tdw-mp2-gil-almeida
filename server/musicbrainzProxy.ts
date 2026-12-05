import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

const prefix = "/api/musicbrainz";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Development and production share the same bounded queue and cache per process.
export function createMusicbrainzMiddleware() {
  let tail = Promise.resolve();
  let lastStart = 0;
  let pending = 0;
  let cooldownUntil = 0;
  const maxRetryWait = 5000;
  const defaultRetryWait = 2000;
  const cache = new Map<string, { expiresAt: number; body: unknown }>();
  const ttl = 5 * 60 * 1000;
  const maxCacheEntries = 100;

  function readCache(key: string) {
    const entry = cache.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) { cache.delete(key); return undefined; }
    return entry;
  }

  function retryDelay(response: Response) {
    const value = response.headers.get("Retry-After")?.trim();
    if (!value) return defaultRetryWait;
    if (/^\d+$/.test(value)) return Math.max(defaultRetryWait, Number(value) * 1000);
    const date = Date.parse(value);
    return Number.isFinite(date) ? Math.max(defaultRetryWait, date - Date.now()) : defaultRetryWait;
  }

  function unavailable(res: ServerResponse, status = 503) {
    if (res.destroyed || res.writableEnded) return;
    res.setHeader("Retry-After", String(Math.max(1, Math.ceil((cooldownUntil - Date.now()) / 1000))));
    json(res, status, { error: "MusicBrainz is temporarily unavailable. Please try again shortly." });
  }

  function json(res: ServerResponse, status: number, body: unknown) {
    if (res.destroyed || res.writableEnded) return;
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    if (status >= 400) res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(body));
  }

  function middleware(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const incoming = new URL(req.url ?? "/", "http://localhost");
    if (!incoming.pathname.startsWith(`${prefix}/`)) return next();
    if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });
    const path = incoming.pathname.slice(prefix.length);
    const groupLookup = path.startsWith("/release-group/") && uuid.test(path.slice(15));
    const releaseLookup = path.startsWith("/release/") && uuid.test(path.slice(9));
    const artistLookup = path.startsWith("/artist/") && uuid.test(path.slice(8));
    const browse = path === "/release";
    const search = path === "/release-group";
    if (!search && !groupLookup && !releaseLookup && !browse && !artistLookup) return json(res, 404, { error: "Unknown endpoint" });
    const upstream = new URL(`https://musicbrainz.org/ws/2${path}`);
    upstream.searchParams.set("fmt", "json");
    if (search) {
      const query = incoming.searchParams.get("query") ?? "";
      const offset = Number(incoming.searchParams.get("offset") ?? "0");
      if (!query || query.length > 1000 || !Number.isInteger(offset) || offset < 0 || offset > 9990) {
        return json(res, 400, { error: "Invalid search parameters" });
      }
      upstream.searchParams.set("query", query);
      upstream.searchParams.set("limit", "10");
      upstream.searchParams.set("offset", String(offset));
    } else if (browse) {
      const group = incoming.searchParams.get("release-group") ?? "";
      const offset = Number(incoming.searchParams.get("offset") ?? "0");
      if (!uuid.test(group) || !Number.isSafeInteger(offset) || offset < 0 || offset > 10000) {
        return json(res, 400, { error: "Invalid release browse parameters" });
      }
      upstream.searchParams.set("release-group", group);
      upstream.searchParams.set("offset", String(offset));
      upstream.searchParams.set("limit", "25");
      upstream.searchParams.set("inc", "media");
    } else if (releaseLookup) {
      upstream.searchParams.set("inc", "recordings+labels");
    } else if (artistLookup) {
      upstream.searchParams.set("inc", "genres+url-rels");
    } else {
      upstream.searchParams.set("inc", "artist-credits+genres");
    }
    const contact = process.env.ROTATION_CONTACT?.trim();
    if (!contact) return json(res, 503, { error: "Set ROTATION_CONTACT before starting the server" });
    const key = upstream.toString();
    const cached = readCache(key);
    if (cached) return json(res, 200, cached.body);
    if (cooldownUntil - Date.now() > maxRetryWait) return unavailable(res);
    if (pending >= 20) return json(res, 429, { error: "Local request queue is full" });
    pending++;
    tail = tail.then(async () => {
      try {
        if (res.destroyed) return;
        const cached = readCache(key);
        if (cached) return json(res, 200, cached.body);
        async function fetchUpstream() {
          await pause(Math.max(0, lastStart + 1100 - Date.now(), cooldownUntil - Date.now()));
          if (res.destroyed) return undefined;
          lastStart = Date.now();
          return fetch(upstream, {
            headers: { "User-Agent": `Rotation/0.1.0 (${contact})`, Accept: "application/json" },
            signal: AbortSignal.timeout(15000),
          });
        }
        if (cooldownUntil - Date.now() > maxRetryWait) return unavailable(res);
        let response = await fetchUpstream();
        if (!response) return;
        // Retry only once, inside the shared rate-limited queue.
        for (let attempt = 0; response.status === 503 || response.status === 429; attempt++) {
          const status = response.status;
          const delay = retryDelay(response);
          cooldownUntil = Math.max(cooldownUntil, Date.now() + delay);
          console.warn(JSON.stringify({ event: "musicbrainz_unavailable", status, attempt: attempt + 1, retryDelayMs: delay, endpoint: path.split("/")[1] }));
          await response.body?.cancel().catch(() => undefined);
          if (attempt === 1 || delay > maxRetryWait) return unavailable(res, status);
          response = await fetchUpstream();
          if (!response) return;
        }
        if (!response.ok) return json(res, response.status, { error: `MusicBrainz HTTP ${response.status}` });
        const body: unknown = await response.json();
        if (cache.size >= maxCacheEntries) {
          const oldest = cache.keys().next().value;
          if (oldest !== undefined) cache.delete(oldest);
        }
        cache.set(key, { expiresAt: Date.now() + ttl, body });
        json(res, 200, body);
      } catch {
        json(res, 502, { error: "Unable to contact MusicBrainz" });
      } finally {
        pending--;
      }
    });
  }

  return middleware;
}

export function musicbrainzProxy(): Plugin {
  const middleware = createMusicbrainzMiddleware();
  return {
    name: "rotation-musicbrainz-proxy",
    configureServer(server) { server.middlewares.use(middleware); },
    configurePreviewServer(server) { server.middlewares.use(middleware); },
  };
}
