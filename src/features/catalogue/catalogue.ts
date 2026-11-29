import type { Album } from "../../types/album";
import type { ExploreSort } from "../../types/filters";

export const ALBUMS_PER_PAGE = 10;

export function selectAlbums(albums: Album[], query: string, sort: ExploreSort) {
  const normalized = query.trim().toLowerCase();
  const filtered = albums.filter(({ title, artist }) =>
    `${title} ${artist}`.toLowerCase().includes(normalized),
  );
  if (sort === "release-year") return filtered.sort((a, b) => (b.year ?? -1) - (a.year ?? -1));
  if (sort === "artist") return filtered.sort((a, b) => a.artist.localeCompare(b.artist));
  return filtered;
}

export function paginateAlbums(albums: Album[], requestedPage: number) {
  const total = albums.length;
  const pageCount = Math.ceil(total / ALBUMS_PER_PAGE);
  const page = Math.min(requestedPage, Math.max(1, pageCount));
  const offset = (page - 1) * ALBUMS_PER_PAGE;
  const items = albums.slice(offset, offset + ALBUMS_PER_PAGE);
  return { items, total, pageCount, page, first: total ? offset + 1 : 0, last: offset + items.length };
}
