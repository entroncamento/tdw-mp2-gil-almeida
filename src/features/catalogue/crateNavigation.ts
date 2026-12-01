import type { Album } from "../../types/album";

/** An unknown or stale selection falls back to the first result on this page. */
export function getCrateIndex(albums: Pick<Album, "id">[], selected: string | null): number {
  return Math.max(0, albums.findIndex(album => String(album.id) === selected));
}
