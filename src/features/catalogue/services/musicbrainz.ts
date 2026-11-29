import type { Album, AlbumDetails } from "../../../types/album";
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

export function buildAlbumQuery(query: string) {
  const term = query.trim().slice(0, 120).replace(/[\\"]/g, "\\$&");
  const base = "primarytype:album AND status:official";
  return term ? `${base} AND (releasegroup:"${term}" OR artist:"${term}")` : base;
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

async function request(path: string, params: URLSearchParams, signal?: AbortSignal): Promise<unknown> {
  const base = (import.meta.env.VITE_MUSICBRAINZ_BASE_URL || "/api/musicbrainz").replace(/\/$/, "");
  const response = await fetch(`${base}${path}?${params}`, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const reason = payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string" ? payload.error : `HTTP ${response.status}`;
    throw new CatalogueError(reason, response.status);
  }
  return response.json();
}

export async function searchAlbums(query: string, page: number, signal?: AbortSignal) {
  if (!Number.isInteger(page) || page < 1 || page > MAX_CATALOGUE_PAGES) throw new CatalogueError("Invalid page");
  const params = new URLSearchParams({ query: buildAlbumQuery(query), offset: String((page - 1) * MUSICBRAINZ_PAGE_SIZE) });
  return adaptAlbumSearch(await request("/release-group", params, signal));
}

export async function getAlbum(id: string, signal?: AbortSignal) {
  if (!isMusicBrainzId(id)) throw new CatalogueError("Invalid album identifier", 404);
  return adaptReleaseGroup(await request(`/release-group/${id}`, new URLSearchParams(), signal));
}
