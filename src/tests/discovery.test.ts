import { describe, expect, it } from "vitest";
import { discoveryMode, discoverySource, exploreSource } from "../features/catalogue/discovery";
import { editorialAlbumSource, editorialDiscoveryPage } from "../features/catalogue/editorialDiscovery";
import { committedSearch } from "../features/catalogue/searchPreferences";
import { isMusicBrainzId } from "../utils/musicbrainzId";

function allEditorialAlbums(scope: "all" | "main", sort: "recent" | "release-year" = "recent") {
  const { pageCount } = editorialDiscoveryPage(1, scope, sort);
  return Array.from({ length: pageCount }, (_, index) => editorialDiscoveryPage(index + 1, scope, sort).items).flat();
}

describe("Explore catalogue selection", () => {
  it("defaults to Discovery with or without the local backend", () => {
    expect(discoveryMode(new URLSearchParams(), true)).toBe("discovery");
    expect(discoveryMode(new URLSearchParams(), false)).toBe("discovery");
    expect(discoveryMode(new URLSearchParams("catalogue=local"), false)).toBe("online");
  });
  it("preserves explicit source choices and defaults unknown modes", () => {
    expect(discoveryMode(new URLSearchParams("catalogue=local"), true)).toBe("local");
    expect(discoveryMode(new URLSearchParams("catalogue=online"), true)).toBe("online");
    expect(discoveryMode(new URLSearchParams("catalogue=invalid"), true)).toBe("discovery");
  });
  it("uses local results as the primary independently paginated source", () => {
    expect(discoverySource("discovery")).toBe("local");
    expect(discoverySource("local")).toBe("local");
    expect(discoverySource("online")).toBe("online");
  });
  it("opens on the editorial list, searches the full catalogue, and returns after clearing", () => {
    expect(exploreSource("discovery", "", true)).toEqual({ editorial: true, community: true, catalogue: "local" });
    const params = committedSearch(new URLSearchParams("page=2"), "OK Computer");
    expect(exploreSource("discovery", params.get("q") ?? "", true)).toEqual({ editorial: false, community: false, catalogue: "online" });
    const cleared = committedSearch(params, "");
    expect(cleared.has("page")).toBe(false);
    expect(exploreSource("discovery", cleared.get("q") ?? "", true).editorial).toBe(true);
  });

  it("honours explicit sources and uses the ordinary catalogue without Laravel", () => {
    expect(exploreSource("local", "", true)).toEqual({ editorial: false, community: false, catalogue: "local" });
    expect(exploreSource("online", "", true)).toEqual({ editorial: false, community: false, catalogue: "online" });
    expect(exploreSource("discovery", "", false)).toEqual({ editorial: true, community: false, catalogue: "online" });
  });

  it("opens on the varied SPINE editorial picks and paginates the complete selection", () => {
    const first = editorialDiscoveryPage(1, "main", "recent");
    expect(first.items.map(album => album.title)).toEqual([
      "O Monstro Precisa de Amigos", "Velocity : Design : Comfort", "Journey in Satchidananda",
      "Funcrusher Plus", "Through the Looking Glass", "Beat", "Hex", "The Expanding Universe",
      "Space 1.8", "Those Who Throw Objects at the Crocodiles Will Be Asked to Retrieve Them",
    ]);
    expect(first.items.every(album => editorialAlbumSource(album.id) === "SPINE editorial")).toBe(true);
    expect(first.total).toBe(99);
    expect(first.pageCount).toBe(10);
    expect(editorialDiscoveryPage(10, "main", "recent").items).toHaveLength(9);
    expect(editorialDiscoveryPage(11, "main", "recent").page).toBe(10);
    const albums = allEditorialAlbums("all");
    const ids = albums.map(album => String(album.id));
    expect(ids.every(isMusicBrainzId)).toBe(true);
    expect(ids).toHaveLength(100);
    expect(new Set(ids).size).toBe(100);
    const registry = albums.filter(album => editorialAlbumSource(album.id).startsWith("National Recording Registry"));
    expect(registry).toHaveLength(18);
    expect(registry[0]?.title).toBe("The Blues and the Abstract Truth");
    expect(registry.at(-1)?.title).toBe("Dookie");
  });

  it("applies album type and explicit sorting before pagination", () => {
    expect(allEditorialAlbums("all").some(album => album.title === "The Köln Concert")).toBe(true);
    expect(allEditorialAlbums("main").map(album => album.id)).toEqual(
      allEditorialAlbums("all").filter(album => album.title !== "The Köln Concert").map(album => album.id),
    );
    const years = allEditorialAlbums("all", "release-year").map(album => album.year);
    expect(years).toEqual([...years].sort((a, b) => Number(b) - Number(a)));
  });
});
