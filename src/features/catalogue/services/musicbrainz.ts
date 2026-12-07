import type { Album, AlbumDetails, ReleaseSummary, ReleaseDetail, Track } from "../../../types/album";
import type { AlbumScope, ExploreSort } from "../../../types/filters";
import { isMusicBrainzId } from "../../../utils/musicbrainzId";
export { isMusicBrainzId } from "../../../utils/musicbrainzId";

export const MAX_CATALOGUE_PAGES = 1000;
export const MUSICBRAINZ_PAGE_SIZE = 10;

export class CatalogueError extends Error {
  constructor(message: string, public readonly status?: number, public readonly retryAfterMs?: number) { super(message); }
}

// Only retry temporary Laravel responses that advertise a bounded delay.
export function shouldRetryCatalogue(failureCount: number, error: unknown): boolean {
  return failureCount < 1 && error instanceof CatalogueError && error.status === 503
    && error.retryAfterMs !== undefined && error.retryAfterMs >= 0 && error.retryAfterMs <= 30_000;
}

export function catalogueRetryDelay(_attempt: number, error: unknown): number {
  return error instanceof CatalogueError ? Math.max(1000, error.retryAfterMs ?? 0) + 250 : 1000;
}

type JsonObject = Record<string, unknown>;
const object = (value: unknown): JsonObject => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new CatalogueError("Invalid catalogue response");
  }
  return value as JsonObject;
};
const text = (value: unknown) => typeof value === "string" ? value : "";

export function buildAlbumQuery(query: string, scope: AlbumScope = "main", includeSoundtracks = false) {
  const term = query.trim().slice(0, 120).replace(/[\\"]/g, "\\$&");
  const soundtracks = Boolean(term) && includeSoundtracks;
  const base = soundtracks
    ? "(primarytype:album OR secondarytype:soundtrack) AND status:official"
    : "primarytype:album AND status:official";
  const scoped = scope === "main"
    ? `${base} AND ${soundtracks ? "(secondarytype:soundtrack OR " : ""}NOT (secondarytype:live OR secondarytype:compilation OR secondarytype:remix OR secondarytype:demo OR secondarytype:"dj-mix")${soundtracks ? ")" : ""}`
    : base;
  return term ? `${scoped} AND (releasegroup:"${term}" OR artist:"${term}"^4)` : scoped;
}

export function adaptReleaseGroup(value: unknown): { album: Album; details: AlbumDetails } {
  const row = object(value);
  const id = text(row.id);
  const title = text(row.title);
  if (!isMusicBrainzId(id) || !title) throw new CatalogueError("Invalid album identifier or title");
  const credits = Array.isArray(row["artist-credit"]) ? row["artist-credit"] : [];
  const artistCredits = credits.flatMap((credit: unknown) => {
    const c = object(credit);
    const entity = c.artist ? object(c.artist) : {};
    const name = text(c.name) || text(entity.name);
    const artistId = text(entity.id).toLowerCase();
    return name ? [{ name, joinPhrase: text(c.joinphrase), id: isMusicBrainzId(artistId) ? artistId : undefined }] : [];
  });
  const artist = artistCredits.map(credit => credit.name + credit.joinPhrase).join("").trim() || "Unknown artist";
  const yearText = /^\d{4}/.exec(text(row["first-release-date"]))?.[0];
  const genres = Array.isArray(row.genres) ? row.genres.map((genre: unknown) => text(object(genre).name)).filter(Boolean) : [];
  return {
    album: { id, title, artist, year: yearText ? Number(yearText) : null, catalogue: "", },
    details: { type: text(row["primary-type"]) || "Unknown", genres, artistCredits, relatedAlbumIds: [] },
  };
}

export function adaptAlbumSearch(value: unknown) {
  const row = object(value);
  const total = row.count;
  if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 0 || !Array.isArray(row["release-groups"])) {
    throw new CatalogueError("Invalid catalogue search response");
  }
  return { items: row["release-groups"].map((group: unknown) => adaptReleaseGroup(group).album), total, stale: false };
}

async function request(path: string, params: URLSearchParams, signal?: AbortSignal, baseUrl?: string): Promise<unknown> {
  const base = (baseUrl || import.meta.env.VITE_MUSICBRAINZ_BASE_URL || "/api/musicbrainz").replace(/\/$/, "");
  const response = await fetch(`${base}${path}?${params}`, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const error = payload && typeof payload === "object" && "error" in payload ? payload.error : undefined;
    const reason = response.status === 429 && baseUrl ? "Too many catalogue requests. Try again shortly."
      : typeof error === "string" ? error
      : error && typeof error === "object" && "message" in error && typeof error.message === "string"
        ? error.message : `HTTP ${response.status}`;
    const retryAfter = baseUrl && (response.status === 429 || response.status === 503) ? response.headers.get("Retry-After") : null;
    const retryAfterMs = retryAfter !== null && /^\d+$/.test(retryAfter.trim())
      ? Number(retryAfter) * 1000 : undefined;
    throw new CatalogueError(reason, response.status, retryAfterMs);
  }
  return response.json();
}

export type CatalogueSource = "online" | "local";
export type CommunityRating = { value: number; votes: number };

export function localCatalogueAvailable(): boolean {
  return Boolean(import.meta.env.VITE_CATALOGUE_SEARCH_BASE_URL);
}

export async function communityAlbums(page: number, scope: AlbumScope, sort: ExploreSort, signal?: AbortSignal) {
  const offset = (page - 1) * MUSICBRAINZ_PAGE_SIZE;
  const params = new URLSearchParams({ offset: String(offset), limit: String(MUSICBRAINZ_PAGE_SIZE), scope, sort });
  const payload = object(await request("/community-albums", params, signal, import.meta.env.VITE_CATALOGUE_SEARCH_BASE_URL));
  const meta = object(payload.meta);
  if (typeof meta.available !== "boolean" || meta.offset !== offset || meta.limit !== MUSICBRAINZ_PAGE_SIZE || !Array.isArray(payload.data)) {
    throw new CatalogueError("Invalid community catalogue response");
  }
  const result = adaptAlbumSearch({ count: meta.total, "release-groups": payload.data });
  const ratings = new Map<string, CommunityRating>();
  for (const [index, raw] of payload.data.entries()) {
    const { value, votes } = object(object(raw).rating);
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 5
      || typeof votes !== "number" || !Number.isSafeInteger(votes) || votes < 1) {
      throw new CatalogueError("Invalid MusicBrainz rating");
    }
    ratings.set(String(result.items[index].id), { value, votes });
  }
  return { ...result, available: meta.available, partial: meta.partial === true, ratings };
}

export function buildProfileAlbumQuery(query: string) {
  const base = buildAlbumQuery("", "main");
  const phrase = buildAlbumQuery(query, "main");
  const words = query.trim().slice(0, 120).match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length < 2) return phrase;
  const clauses = words.map(word => `(releasegroup:"${word}" OR artist:"${word}")`).join(" AND ");
  const exact = phrase.slice(base.length + " AND ".length);
  const expanded = `${base} AND (${exact} OR (${clauses}))`;
  if (expanded.length <= 500) return expanded;
  const compact = `${base} AND ${clauses}`;
  return compact.length <= 500 ? compact : phrase;
}

export function searchProfileAlbums(query: string, page: number, signal?: AbortSignal) {
  return searchAlbumPage(buildProfileAlbumQuery(query), page, signal);
}

export async function searchAlbums(query: string, page: number, signal?: AbortSignal, scope: AlbumScope = "main", source: CatalogueSource = "online", sort: ExploreSort = "recent") {
  return searchAlbumPage(buildAlbumQuery(query, scope, true), page, signal, source, { query, scope, sort });
}

async function searchAlbumPage(expression: string, page: number, signal?: AbortSignal, source: CatalogueSource = "online", local?: { query: string; scope: AlbumScope; sort: ExploreSort }) {
  if (!Number.isInteger(page) || page < 1 || page > MAX_CATALOGUE_PAGES) throw new CatalogueError("Invalid page");
  const params = new URLSearchParams({ query: expression, offset: String((page - 1) * MUSICBRAINZ_PAGE_SIZE) });
  const laravelBase = import.meta.env.VITE_CATALOGUE_SEARCH_BASE_URL;
  if (source === "local" && !laravelBase) throw new CatalogueError("Local catalogue is not available in this deployment");
  if (laravelBase) {
    if (source === "local" && local) {
      params.set("query", local.query.trim().slice(0, 120));
      params.set("scope", local.scope);
      if (local.sort !== "recent") params.set("sort", local.sort);
    }
    params.set("limit", String(MUSICBRAINZ_PAGE_SIZE));
    const payload = object(await request(source === "local" ? "/local-search" : "/search", params, signal, laravelBase));
    const meta = object(payload.meta);
    if (meta.offset !== (page - 1) * MUSICBRAINZ_PAGE_SIZE || meta.limit !== MUSICBRAINZ_PAGE_SIZE) {
      throw new CatalogueError("Invalid catalogue pagination");
    }
    if (source === "local" && (meta.source !== "local" || meta.partial !== true)) throw new CatalogueError("Invalid local catalogue response");
    return { ...adaptAlbumSearch({ count: meta.total, "release-groups": payload.data }), stale: meta.stale === true };
  }
  return adaptAlbumSearch(await request("/release-group", params, signal));
}

export function getArtistAlbums(id: string, page: number, signal?: AbortSignal) {
  if (!isMusicBrainzId(id)) throw new CatalogueError("Invalid artist identifier", 404);
  return searchAlbumPage(`arid:${id} AND ${buildAlbumQuery("", "all")}`, page, signal);
}

export async function getArtist(id: string, signal?: AbortSignal) {
  if (!isMusicBrainzId(id)) throw new CatalogueError("Invalid artist identifier", 404);
  const base = import.meta.env.VITE_CATALOGUE_DETAIL_BASE_URL || import.meta.env.VITE_CATALOGUE_SEARCH_BASE_URL;
  const response = object(await request(`/${base ? "artists" : "artist"}/${id}`, new URLSearchParams(), signal, base));
  const row = base ? object(response.data) : response;
  const name = text(row.name);
  if (row.id !== id || !name.trim()) throw new CatalogueError("Invalid artist metadata");
  const area = row.area ? text(object(row.area).name) : "";
  const life = row["life-span"] ? object(row["life-span"]) : {};
  const wikipedia = array(row.relations).flatMap(relation => {
    const entry = object(relation);
    return entry.type === "wikipedia" && entry.url ? [text(object(entry.url).resource)] : [];
  }).find(url => /^https:\/\/[a-z0-9-]+\.wikipedia\.org\/wiki\//i.test(url));
  return {
    name, area, wikipedia, description: text(row.disambiguation), type: text(row.type),
    began: /^\d{4}/.exec(text(life.begin))?.[0], ended: /^\d{4}/.exec(text(life.end))?.[0],
    genres: array(row.genres).map(genre => text(object(genre).name)).filter(Boolean),
  };
}

export async function getAlbum(id: string, signal?: AbortSignal) {
  if (!isMusicBrainzId(id)) throw new CatalogueError("Invalid album identifier", 404);
  const laravelBase = import.meta.env.VITE_CATALOGUE_DETAIL_BASE_URL;
  if (laravelBase) {
    const payload = object(await request(`/albums/${id}`, new URLSearchParams({ metadata: "1" }), signal, laravelBase));
    const result = adaptCatalogueAlbum(payload.data);
    if (result.album.id !== id.toLowerCase()) throw new CatalogueError("Unexpected album identifier");
    return result;
  }
  return adaptReleaseGroup(await request(`/release-group/${id}`, new URLSearchParams(), signal));
}

// Keep the UI contract independent of the Laravel response field names.
export function adaptCatalogueAlbum(value: unknown) {
  const row = object(value);
  if (!Array.isArray(row.artists) || !Array.isArray(row.genres)) {
    throw new CatalogueError("Invalid catalogue album metadata");
  }
  return adaptReleaseGroup({
    id: row.mbid, title: row.title,
    "first-release-date": row.first_release_date, "primary-type": row.primary_type,
    "artist-credit": row.artists.map((item: unknown) => {
      const credit = object(item);
      return { name: credit.credited_name, joinphrase: credit.join_phrase, artist: { id: credit.mbid, name: credit.name } };
    }),
    genres: row.genres,
  });
}

export const RELEASE_PAGE_SIZE = 25;
export const MAX_RELEASE_OFFSET = 10000;
const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];

export function adaptRelease(value: unknown): ReleaseSummary {
  const row = object(value);
  const id = text(row.id);
  const title = text(row.title);
  if (!isMusicBrainzId(id) || !title) throw new CatalogueError("Invalid edition response");
  return {
    id, title, date: text(row.date), country: text(row.country), status: text(row.status),
    disambiguation: text(row.disambiguation),
    formats: [...new Set(array(row.media).map((item) => text(object(item).format)).filter(Boolean))],
  };
}

export function adaptReleasePage(value: unknown) {
  const row = object(value);
  const total = row["release-count"];
  if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 0 || !Array.isArray(row.releases)) {
    throw new CatalogueError("Invalid edition list response");
  }
  return { total, items: row.releases.map(adaptRelease) };
}

function formatDuration(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function adaptReleaseDetail(value: unknown): ReleaseDetail {
  const row = object(value);
  const media = array(row.media).map((item, index) => {
    const medium = object(item);
    const tracks: Track[] = array(medium.tracks).map((item, trackIndex) => {
      const track = object(item);
      const recording = track.recording ? object(track.recording) : {};
      const length = track.length ?? recording.length;
      const durationMs = typeof length === "number" && Number.isFinite(length) && length >= 0 ? length : undefined;
      return {
        number: typeof track.position === "number" && track.position > 0 ? track.position : trackIndex + 1,
        positionLabel: text(track.number) || undefined,
        title: text(track.title) || text(recording.title) || "Unknown track",
        durationMs,
        duration: durationMs === undefined ? undefined : formatDuration(durationMs),
      };
    });
    return {
      position: typeof medium.position === "number" ? medium.position : index + 1,
      title: text(medium.title), format: text(medium.format), tracks,
    };
  });
  const labelInfo = array(row["label-info"]).map(object);
  return {
    ...adaptRelease(row), media,
    labels: [...new Set(labelInfo.map((entry) => entry.label ? text(object(entry.label).name) : "").filter(Boolean))],
    catalogueNumbers: [...new Set(labelInfo.map((entry) => text(entry["catalog-number"])).filter(Boolean))],
  };
}

export function adaptCatalogueRelease(value: unknown): ReleaseDetail {
  const row = object(value);
  if (!Array.isArray(row.media) || !Array.isArray(row.labels)) {
    throw new CatalogueError("Invalid catalogue edition metadata");
  }
  const edition = adaptReleaseDetail({
    id: row.mbid, title: row.title, date: row.release_date,
    country: row.country, status: row.status, disambiguation: row.disambiguation,
    media: row.media.map((item: unknown) => {
      const medium = object(item);
      if (!Array.isArray(medium.tracks)) throw new CatalogueError("Invalid catalogue tracklist");
      return { ...medium, tracks: medium.tracks.map((item: unknown) => {
        const track = object(item);
        const recording = object(track.recording);
        return { ...track, length: track.duration_ms, recording: { ...recording, length: recording.duration_ms } };
      }) };
    }),
    "label-info": row.labels.map((item: unknown) => {
      const entry = object(item);
      return { label: entry.label, "catalog-number": entry.catalogue_number };
    }),
  });
  const album = row.album && typeof row.album === 'object' ? text(object(row.album).mbid) : '';
  return isMusicBrainzId(album) ? { ...edition, albumId: album } : edition;
}

function nextReleaseOffset(offset: number, count: number, total: number): number | null {
  const next = offset + count;
  return count > 0 && next < total && next <= MAX_RELEASE_OFFSET ? next : null;
}

export function adaptCatalogueReleasePage(value: unknown, offset: number) {
  const payload = object(value);
  const meta = object(payload.meta);
  const page = adaptReleasePage({ "release-count": meta.total, releases: payload.data });
  const nextOffset = nextReleaseOffset(offset, page.items.length, page.total);
  if (meta.offset !== offset || meta.limit !== RELEASE_PAGE_SIZE
    || page.items.length > RELEASE_PAGE_SIZE
    || page.items.length > Math.max(0, page.total - offset)
    || (page.items.length === 0 && offset < page.total)
    || meta.next_offset !== nextOffset) {
    throw new CatalogueError("Invalid catalogue edition pagination");
  }
  return { ...page, nextOffset };
}

export async function getReleases(groupId: string, offset: number, signal?: AbortSignal) {
  if (!isMusicBrainzId(groupId) || !Number.isSafeInteger(offset) || offset < 0 || offset > MAX_RELEASE_OFFSET) {
    throw new CatalogueError("Invalid edition browse parameters");
  }
  const laravelBase = import.meta.env.VITE_CATALOGUE_DETAIL_BASE_URL;
  if (laravelBase) {
    const params = new URLSearchParams({ offset: String(offset), limit: String(RELEASE_PAGE_SIZE) });
    return adaptCatalogueReleasePage(await request(`/albums/${groupId}/releases`, params, signal, laravelBase), offset);
  }
  const page = adaptReleasePage(await request("/release", new URLSearchParams({ "release-group": groupId, offset: String(offset) }), signal));
  return { ...page, nextOffset: nextReleaseOffset(offset, page.items.length, page.total) };
}

export async function getRelease(id: string, signal?: AbortSignal) {
  if (!isMusicBrainzId(id)) throw new CatalogueError("Invalid edition identifier", 404);
  const laravelBase = import.meta.env.VITE_CATALOGUE_DETAIL_BASE_URL;
  if (laravelBase) {
    const payload = object(await request(`/releases/${id}`, new URLSearchParams({ metadata: "1" }), signal, laravelBase));
    const result = adaptCatalogueRelease(payload.data);
    if (result.id !== id.toLowerCase()) throw new CatalogueError("Unexpected edition identifier");
    return result;
  }
  return adaptReleaseDetail(await request(`/release/${id}`, new URLSearchParams(), signal));
}
