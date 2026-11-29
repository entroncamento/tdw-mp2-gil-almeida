import type { AlbumId } from "../../../types/album";
import { isMusicBrainzId } from "../../../utils/musicbrainzId";

export type CoverArtSize = 250 | 500 | 1200;

export function getCoverArtUrl(id: AlbumId, size: CoverArtSize = 250): string | null {
  if (typeof id !== "string" || !isMusicBrainzId(id)) return null;
  return `https://coverartarchive.org/release-group/${id.toLowerCase()}/front-${size}`;
}
