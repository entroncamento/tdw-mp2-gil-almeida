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
  const cache = new Map<string, { expiresAt: number; body: unknown }>();
  const ttl = 5 * 60 * 1000;
  const maxCacheEntries = 100;

  function readCache(key: string) {
    const entry = cache.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) { cache.delete(key); return undefined; }
    return entry;
  }

  function json(res: ServerResponse, status: number, body: unknown) {
    if (res.destroyed || res.writableEnded) return;
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(body));
  }

  function middleware(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const incoming = new URL(req.url ?? "/", "http://localhost");
    if (!incoming.pathname.startsWith(`${prefix}/`)) return next();
    if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });
    const path = incoming.pathname.slice(prefix.length);
    const groupLookup = path.startsWith("/release-group/") && uuid.test(path.slice(15));
    const releaseLookup = path.startsWith("/release/") && uuid.test(path.slice(9));
    const browse = path === "/release";
    const search = path === "/release-group";
    if (!search && !groupLookup && !releaseLookup && !browse) return json(res, 404, { error: "Unknown endpoint" });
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
    } else {
      upstream.searchParams.set("inc", "artist-credits+genres");
    }
    const contact = process.env.ROTATION_CONTACT?.trim();
    if (!contact) return json(res, 503, { error: "Set ROTATION_CONTACT before starting the server" });
    const key = upstream.toString();
    const cached = readCache(key);
    if (cached) return json(res, 200, cached.body);
    if (pending >= 20) return json(res, 429, { error: "Local request queue is full" });
    pending++;
    tail = tail.then(async () => {
      try {
        if (res.destroyed) return;
        const cached = readCache(key);
        if (cached) return json(res, 200, cached.body);
        await pause(Math.max(0, lastStart + 1100 - Date.now()));
        if (res.destroyed) return;
        lastStart = Date.now();
        const response = await fetch(upstream, {
          headers: { "User-Agent": `Rotation/0.1.0 (${contact})`, Accept: "application/json" },
          signal: AbortSignal.timeout(15000),
        });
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
