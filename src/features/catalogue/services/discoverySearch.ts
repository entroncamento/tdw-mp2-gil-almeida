import type { Album } from "../../../types/album";
import { CatalogueError } from "./musicbrainz";
import { isMusicBrainzId } from "../../../utils/musicbrainzId";

async function discoveryRequest(path: string, params: URLSearchParams, signal?: AbortSignal) {
  const base = import.meta.env.VITE_CATALOGUE_SEARCH_BASE_URL;
  const response = await fetch(`${base}/discovery/${path}?${params}`, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new CatalogueError("Album catalogue temporarily unavailable", response.status);
  return response.json();
}

export async function discoverySearch(q: string, sort: string, scope: string, signal?: AbortSignal): Promise<(Album & { kind: string })[]> {
  const data = await discoveryRequest("search", new URLSearchParams({ q, sort, scope }), signal);
  if (!Array.isArray(data.items)) throw new CatalogueError("Invalid discovery response");
  return data.items;
}

export type AlbumMatch = { id: string; title: string; date: string | null };
export async function resolveDiscoveryAlbum(title: string, artist: string, signal?: AbortSignal): Promise<{matches: AlbumMatch[]; partial: boolean}> {
  const data = await discoveryRequest("match", new URLSearchParams({ title, artist }), signal);
  if (!Array.isArray(data.matches) || !data.matches.every((m: AlbumMatch) => isMusicBrainzId(m.id))) throw new CatalogueError("Invalid album matches");
  return { matches: data.matches, partial: data.partial === true };
}
