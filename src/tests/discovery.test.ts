import { describe, expect, it } from "vitest";
import { additionalMatches, discoveryMode, discoverySource, shouldSearchComplement } from "../features/catalogue/discovery";
import type { Album } from "../types/album";

const record = (id: string, title = id): Album => ({ id, title, artist: "Artist", year: null, catalogue: "" });

describe("Local-first discovery", () => {
  it("defaults to discovery only when the local backend is available", () => {
    expect(discoveryMode(new URLSearchParams(), true)).toBe("discovery");
    expect(discoveryMode(new URLSearchParams(), false)).toBe("online");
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
  it("does not contact the complementary source until the local request settles", () => {
    expect(shouldSearchComplement("discovery", "Radiohead", 1, false)).toBe(false);
    expect(shouldSearchComplement("discovery", "Radiohead", 1, true)).toBe(true);
  });
  it("avoids background global queries for browsing, explicit modes and later local pages", () => {
    expect(shouldSearchComplement("discovery", "  ", 1, true)).toBe(false);
    expect(shouldSearchComplement("discovery", "Radiohead", 2, true)).toBe(false);
    expect(shouldSearchComplement("local", "Radiohead", 1, true)).toBe(false);
    expect(shouldSearchComplement("online", "Radiohead", 1, true)).toBe(false);
  });
  it("deduplicates visible MBIDs without mutating either page or merging distinct editions by title", () => {
    const local = [record("a", "Same title")];
    const global = [record("a", "Different title"), record("b", "Same title"), record("b"), record("c")];
    expect(additionalMatches(local, global)).toEqual([global[1], global[3]]);
    expect(local).toHaveLength(1);
    expect(global).toHaveLength(4);
    expect(additionalMatches([], global)).toEqual([global[0], global[1], global[3]]);
    expect(additionalMatches(local, [])).toEqual([]);
  });
});
