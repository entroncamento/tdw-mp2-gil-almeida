import { describe, expect, it } from "vitest";
import { getCrateIndex } from "../features/catalogue/crateNavigation";
import { catalogueReturnPath } from "../types/navigation";
import { updateParams } from "../utils/urlFilters";

describe("crate digging navigation", () => {
  const albums = [{ id: "a" }, { id: 2 }, { id: "c" }];
  it("restores a selected record, including numeric identifiers", () => {
    expect(getCrateIndex(albums, "2")).toBe(1);
    expect(getCrateIndex(albums, "c")).toBe(2);
  });
  it("falls back to the first record for missing or stale selections", () => {
    expect(getCrateIndex(albums, null)).toBe(0);
    expect(getCrateIndex(albums, "old")).toBe(0);
  });
  it("preserves search, filters and record selection on return from detail", () => {
    const params = updateParams(new URLSearchParams("q=Radiohead&page=2&scope=all&sort=artist"), { mode: "dig", record: "c" });
    expect(catalogueReturnPath(`?${params}`)).toBe("/?q=Radiohead&page=2&scope=all&sort=artist&mode=dig&record=c");
  });
});
