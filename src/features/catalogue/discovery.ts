import type { CatalogueSource } from "./services/musicbrainz";

export type DiscoveryMode = "discovery" | CatalogueSource;

export function exploreSource(mode: DiscoveryMode, query: string, localAvailable: boolean) {
  const searching = Boolean(query.trim());
  const editorial = !searching && mode === "discovery";
  return {
    editorial,
    community: editorial && localAvailable,
    catalogue: !localAvailable || (searching && mode === "discovery") ? "online" as const : discoverySource(mode),
  };
}

export function discoveryMode(params: URLSearchParams, localAvailable: boolean): DiscoveryMode {
  const source = params.get("catalogue");
  if (source === "online") return "online";
  if (source === "local") return localAvailable ? "local" : "online";
  return "discovery";
}

export function discoverySource(mode: DiscoveryMode): CatalogueSource {
  return mode === "online" ? "online" : "local";
}
