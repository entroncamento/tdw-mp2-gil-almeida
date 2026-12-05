import { describe, expect, it } from "vitest";
import { readExploreFilters, readLibraryFilters, updateExploreSort, updateParams } from "../utils/urlFilters";
import { albumReturnPath, catalogueReturnPath, libraryReturnPath } from "../types/navigation";

describe("URL filters", () => {
  it("uses defaults when no parameters are provided", () => {
    expect(readExploreFilters(new URLSearchParams())).toEqual({ query: "", scope: "main", sort: "recent", page: 1 });
  });
  it("restores a shared search URL", () => {
    expect(readExploreFilters(new URLSearchParams("q=Title+Fight&sort=artist&page=2")))
      .toEqual({ query: "Title Fight", scope: "main", sort: "artist", page: 2 });
  });
  it("goes to page one when the sort changes and clears the selected record", () => {
    const original = new URLSearchParams("q=record&catalogue=local&page=2&record=active&sort=artist");
    const next = updateExploreSort(original, "release-year");
    expect(readExploreFilters(next)).toEqual({ query: "record", sort: "release-year", scope: "main", page: 1 });
    expect(next.has("record")).toBe(false);
    expect(next.get("catalogue")).toBe("local");
    expect(updateExploreSort(next, "recent").has("sort")).toBe(false);
  });
  it.each(["-5", "0", "1.5", "abc", "9007199254740992"])("rejects invalid page %s", (page) => {
    expect(readExploreFilters(new URLSearchParams({ page, sort: "invalid" })))
      .toEqual({ query: "", scope: "main", sort: "recent", page: 1 });
  });
  it("restores an all-types filter and defaults invalid values", () => {
    expect(readExploreFilters(new URLSearchParams("scope=all")).scope).toBe("all");
    expect(readExploreFilters(new URLSearchParams("scope=invalid")).scope).toBe("main");
  });
  it("reads a recommendation filter", () => {
    expect(readLibraryFilters(new URLSearchParams("view=to-listen&source=friend&sort=oldest")))
      .toEqual({ activeView: "To Listen", source: "friend", sortOrder: "oldest" });
  });
  it("ignores recommendation filters outside the queue", () => {
    expect(readLibraryFilters(new URLSearchParams("view=collection&source=friend&sort=invalid")))
      .toEqual({ activeView: "Collection", source: "all", sortOrder: "newest" });
  });
  it("updates a copy and preserves unrelated parameters", () => {
    const original = new URLSearchParams("q=radiohead&page=2&sort=artist");
    const updated = updateParams(original, { q: "deftones", page: null });
    expect(updated.toString()).toBe("q=deftones&sort=artist");
    expect(original.toString()).toBe("q=radiohead&page=2&sort=artist");
  });
});

describe("Album return location", () => {
  it("preserves catalogue and library filters", () => {
    expect(catalogueReturnPath("?q=radiohead&page=2")).toBe("/?q=radiohead&page=2");
    expect(libraryReturnPath("?view=collection")).toBe("/library?view=collection");
  });
  it.each(["https://example.com", "//example.com", "/unknown", "/library#fragment"])("rejects %s", (returnTo) => {
    expect(albumReturnPath({ returnTo })).toBe("/");
  });
});
