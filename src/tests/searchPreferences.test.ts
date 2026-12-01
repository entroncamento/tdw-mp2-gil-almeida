import { describe, expect, it } from "vitest";
import { committedSearch, gridDensity, normaliseCatalogueQuery } from "../features/catalogue/searchPreferences";

describe("Catalogue search preferences", () => {
  it("normalises input without altering its internal whitespace", () => {
    expect(normaliseCatalogueQuery("  In Rainbows  ")).toBe("In Rainbows");
    expect(normaliseCatalogueQuery("a".repeat(130))).toHaveLength(120);
    expect(normaliseCatalogueQuery(" ")).toBe("");
  });
  it("commits the search and resets page and old dig selection", () => {
    const source = new URLSearchParams("q=old&page=4&record=abc&mode=dig&sort=artist&scope=all&density=compact");
    expect(committedSearch(source, " Deftones ").toString()).toBe("q=Deftones&sort=artist&scope=all&density=compact");
    expect(source.get("page")).toBe("4");
  });
  it("clears the query while preserving independent filters", () => {
    expect(committedSearch(new URLSearchParams("q=Radiohead&page=2&scope=all"), " ").toString()).toBe("scope=all");
  });
  it("keeps repeated first-page searches stable", () => {
    const source = new URLSearchParams("q=Radiohead&density=compact");
    expect(committedSearch(source, "Radiohead").toString()).toBe(source.toString());
  });
  it("defaults unknown densities to comfortable", () => {
    expect(gridDensity(new URLSearchParams())).toBe("comfortable");
    expect(gridDensity(new URLSearchParams("density=invalid"))).toBe("comfortable");
    expect(gridDensity(new URLSearchParams("density=compact"))).toBe("compact");
  });
});
