import { getCoverArtUrl } from "../catalogue/services/coverArt";
import { isMusicBrainzId } from "../../utils/musicbrainzId";
import type { AlbumId } from "../../types/album";

export type ShelfCoverSource = { url: string; kind: "edition" | "album" };

// Release and release-group IDs represent different entities. Prefer the owned
// edition, but never silently claim a generic album image is an edition scan.
export function shelfCoverSources(albumId: AlbumId, editionId?: string): ShelfCoverSource[] {
  const sources: ShelfCoverSource[] = [];
  if (editionId && isMusicBrainzId(editionId)) {
    sources.push({ url: `https://coverartarchive.org/release/${editionId.toLowerCase()}/front-500`, kind: "edition" });
  }
  const albumUrl = getCoverArtUrl(albumId, 500);
  if (albumUrl) sources.push({ url: albumUrl, kind: "album" });
  return sources;
}

export function shelfCopyKey(items: readonly { key: string }[], requested: string | null): string | null {
  return items.find(item => item.key === requested)?.key ?? items[0]?.key ?? null;
}

export function shelfSelectionParams(params: URLSearchParams, key: string | null, byColour: boolean): URLSearchParams {
  const next = new URLSearchParams(params);
  if (key === null) next.delete("copy"); else next.set("copy", key);
  if (byColour) next.set("shelfOrder", "colour"); else next.delete("shelfOrder");
  return next;
}
