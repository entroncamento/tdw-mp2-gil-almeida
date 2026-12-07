import { knownMatches } from "../editorialDiscovery";
import { wikidataMatches } from "./wikidataMatch";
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
  const known = knownMatches(title, artist);
  if (known.length) return { matches: known.map(a => ({ id: String(a.id), title: a.title, date: String(a.year) })), partial: false };
  let data;
  try {
    data = await discoveryRequest("match", new URLSearchParams({ title, artist }), signal);
  } catch (error) {
    if (!(error instanceof CatalogueError) || error.status !== 503 || signal?.aborted) throw error;
    const matches = await wikidataMatches(title, artist, signal).catch(() => []);
    if (signal?.aborted) throw signal.reason;
    if (!matches.length) throw error;
    return { matches, partial: false };
  }
  if (!Array.isArray(data.matches) || !data.matches.every((m: AlbumMatch) => isMusicBrainzId(m.id))) throw new CatalogueError("Invalid album matches");
  return { matches: data.matches, partial: data.partial === true };
}
