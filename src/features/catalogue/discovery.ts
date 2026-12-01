import type { Album } from "../../types/album";
import type { CatalogueSource } from "./services/musicbrainz";

export type DiscoveryMode = "discovery" | CatalogueSource;

export function discoveryMode(params: URLSearchParams, localAvailable: boolean): DiscoveryMode {
  if (!localAvailable) return "online";
  const source = params.get("catalogue");
  return source === "local" || source === "online" ? source : "discovery";
}

export function discoverySource(mode: DiscoveryMode): CatalogueSource {
  return mode === "online" ? "online" : "local";
}

// Only complement the first page of a submitted search, not every local browse page.
export function shouldSearchComplement(mode: DiscoveryMode, query: string, page: number, localSettled: boolean): boolean {
  return mode === "discovery" && query.trim().length > 0 && page === 1 && localSettled;
}

// The full global search keeps its own pagination and total; this is only a preview.
export function additionalMatches(local: Album[], global: Album[]): Album[] {
  const seen = new Set(local.map(album => album.id));
  return global.filter(album => {
    if (seen.has(album.id)) return false;
    seen.add(album.id);
    return true;
  });
}
