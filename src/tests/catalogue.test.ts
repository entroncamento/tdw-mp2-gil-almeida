import { describe, expect, it } from "vitest";
import { paginateAlbums, selectAlbums } from "../features/catalogue/catalogue";
import type { Album } from "../types/album";

const albums: Album[] = [
  { id: 1, title: "In Rainbows", artist: "Radiohead", year: 2007, catalogue: "" },
  { id: 2, title: "Floral Green", artist: "Title Fight", year: 2012, catalogue: "" },
  { id: 3, title: "Unknown", artist: "A Band", year: null, catalogue: "" },
];

describe("Catalogue selection", () => {
  it("matches title and artist regardless of case", () => {
    expect(selectAlbums(albums, "  RADIOHEAD ", "recent")).toEqual([albums[0]]);
    expect(selectAlbums(albums, "floral", "recent")).toEqual([albums[1]]);
  });
  it("sorts newest first and puts missing years last", () => {
    expect(selectAlbums(albums, "", "release-year").map((album) => album.id)).toEqual([2, 1, 3]);
  });
  it("sorts by artist without mutating its input", () => {
    expect(selectAlbums(albums, "", "artist").map((album) => album.id)).toEqual([3, 1, 2]);
    expect(albums.map((album) => album.id)).toEqual([1, 2, 3]);
  });
  it("returns an empty result for an unmatched query", () => {
    expect(selectAlbums(albums, "zzzz", "recent")).toEqual([]);
  });
});

describe("Local pagination", () => {
  const records = Array.from({ length: 11 }, (_, i) => ({ ...albums[0], id: i + 1 }));
  it("calculates the last partial page", () => {
    const result = paginateAlbums(records, 2);
    expect(result).toMatchObject({ total: 11, pageCount: 2, page: 2, first: 11, last: 11 });
    expect(result.items.map((album) => album.id)).toEqual([11]);
  });
  it("clamps a page above the available count", () => {
    expect(paginateAlbums(records, 99).page).toBe(2);
  });
  it("handles an empty catalogue", () => {
    expect(paginateAlbums([], 1)).toEqual({ items: [], total: 0, pageCount: 0, page: 1, first: 0, last: 0 });
  });
});
