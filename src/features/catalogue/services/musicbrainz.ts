import type { Album, AlbumDetails, ReleaseSummary, ReleaseDetail, Track } from "../../../types/album";
import type { AlbumScope } from "../../../types/filters";
import { isMusicBrainzId } from "../../../utils/musicbrainzId";
export { isMusicBrainzId } from "../../../utils/musicbrainzId";

export const MAX_CATALOGUE_PAGES = 1000;
export const MUSICBRAINZ_PAGE_SIZE = 10;

export class CatalogueError extends Error {
  constructor(message: string, public readonly status?: number) { super(message); }
}

type JsonObject = Record<string, unknown>;
const object = (value: unknown): JsonObject => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new CatalogueError("Invalid catalogue response");
  }
  return value as JsonObject;
};
const text = (value: unknown) => typeof value === "string" ? value : "";

export function buildAlbumQuery(query: string, scope: AlbumScope = "main") {
  const term = query.trim().slice(0, 120).replace(/[\\"]/g, "\\$&");
  const base = "primarytype:album AND status:official";
  const scoped = scope === "main"
    ? `${base} AND NOT (secondarytype:live OR secondarytype:compilation OR secondarytype:remix OR secondarytype:demo OR secondarytype:"dj-mix")`
    : base;
  return term ? `${scoped} AND (releasegroup:"${term}" OR artist:"${term}"^4)` : scoped;
}

export function adaptReleaseGroup(value: unknown): { album: Album; details: AlbumDetails } {
  const row = object(value);
  const id = text(row.id);
  const title = text(row.title);
  if (!isMusicBrainzId(id) || !title) throw new CatalogueError("Invalid album identifier or title");
  const credits = Array.isArray(row["artist-credit"]) ? row["artist-credit"] : [];
  const artist = credits.map((credit: unknown) => {
    const c = object(credit);
    const name = text(c.name) || (c.artist ? text(object(c.artist).name) : "");
    return name + text(c.joinphrase);
  }).join("").trim() || "Unknown artist";
  const yearText = /^\d{4}/.exec(text(row["first-release-date"]))?.[0];
  const genres = Array.isArray(row.genres) ? row.genres.map((genre: unknown) => text(object(genre).name)).filter(Boolean) : [];
  return {
    album: { id, title, artist, year: yearText ? Number(yearText) : null, catalogue: "", },
    details: { type: text(row["primary-type"]) || "Unknown", genres, relatedAlbumIds: [] },
  };
}

export function adaptAlbumSearch(value: unknown) {
  const row = object(value);
  const total = row.count;
  if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 0 || !Array.isArray(row["release-groups"])) {
    throw new CatalogueError("Invalid catalogue search response");
  }
  return { items: row["release-groups"].map((group: unknown) => adaptReleaseGroup(group).album), total };
}

async function request(path: string, params: URLSearchParams, signal?: AbortSignal, baseUrl?: string): Promise<unknown> {
  const base = (baseUrl || import.meta.env.VITE_MUSICBRAINZ_BASE_URL || "/api/musicbrainz").replace(/\/$/, "");
  const response = await fetch(`${base}${path}?${params}`, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const error = payload && typeof payload === "object" && "error" in payload ? payload.error : undefined;
    const reason = typeof error === "string" ? error
      : error && typeof error === "object" && "message" in error && typeof error.message === "string"
        ? error.message : `HTTP ${response.status}`;
    throw new CatalogueError(reason, response.status);
  }
  return response.json();
}

export async function searchAlbums(query: string, page: number, signal?: AbortSignal, scope: AlbumScope = "main") {
  if (!Number.isInteger(page) || page < 1 || page > MAX_CATALOGUE_PAGES) throw new CatalogueError("Invalid page");
  const params = new URLSearchParams({ query: buildAlbumQuery(query, scope), offset: String((page - 1) * MUSICBRAINZ_PAGE_SIZE) });
  const laravelBase = import.meta.env.VITE_CATALOGUE_SEARCH_BASE_URL;
  if (laravelBase) {
    params.set("limit", String(MUSICBRAINZ_PAGE_SIZE));
    const payload = object(await request("/search", params, signal, laravelBase));
    const meta = object(payload.meta);
    if (meta.offset !== (page - 1) * MUSICBRAINZ_PAGE_SIZE || meta.limit !== MUSICBRAINZ_PAGE_SIZE) {
      throw new CatalogueError("Invalid catalogue pagination");
    }
    return adaptAlbumSearch({ count: meta.total, "release-groups": payload.data });
  }
  return adaptAlbumSearch(await request("/release-group", params, signal));
}

export async function getAlbum(id: string, signal?: AbortSignal) {
  if (!isMusicBrainzId(id)) throw new CatalogueError("Invalid album identifier", 404);
  return adaptReleaseGroup(await request(`/release-group/${id}`, new URLSearchParams(), signal));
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

export async function getReleases(groupId: string, offset: number, signal?: AbortSignal) {
  if (!isMusicBrainzId(groupId) || !Number.isSafeInteger(offset) || offset < 0 || offset > MAX_RELEASE_OFFSET) {
    throw new CatalogueError("Invalid edition browse parameters");
  }
  return adaptReleasePage(await request("/release", new URLSearchParams({ "release-group": groupId, offset: String(offset) }), signal));
}

export async function getRelease(id: string, signal?: AbortSignal) {
  if (!isMusicBrainzId(id)) throw new CatalogueError("Invalid edition identifier", 404);
  return adaptReleaseDetail(await request(`/release/${id}`, new URLSearchParams(), signal));
}
