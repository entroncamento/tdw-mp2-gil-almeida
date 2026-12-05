import { describe, expect, it } from "vitest";
import { shelfCoverSources, shelfCopyKey, shelfSelectionParams } from "../features/library/shelfPresentation";

const albumId = "6e335887-60ba-38f0-95af-fae7774336bf";
const releaseId = "200f0a5a-41c4-49f3-b997-1ef5f975f060";

describe("Physical shelf presentation", () => {
  it("prefers the owned release and keeps an album-level fallback", () => {
    expect(shelfCoverSources(albumId, releaseId.toUpperCase())).toEqual([
      { url: `https://coverartarchive.org/release/${releaseId}/front-500`, kind: "edition" },
      { url: `https://coverartarchive.org/release-group/${albumId}/front-500`, kind: "album" },
    ]);
  });
  it("ignores invalid edition identifiers", () => {
    expect(shelfCoverSources(albumId, "invalid")).toEqual([{ url: `https://coverartarchive.org/release-group/${albumId}/front-500`, kind: "album" }]);
    expect(shelfCoverSources(1)).toEqual([]);
  });
  it("retains the selected copy across reordering, even for the same album", () => {
    const copies = [{ key: "10", album: albumId }, { key: "11", album: albumId }];
    expect(shelfCopyKey(copies, "11")).toBe("11");
    expect(shelfCopyKey([...copies].reverse(), "11")).toBe("11");
  });
  it("falls back safely when a selected copy was removed or is on another page", () => {
    expect(shelfCopyKey([{ key: "10" }], "11")).toBe("10");
    expect(shelfCopyKey([], "11")).toBeNull();
    expect(shelfCopyKey([{ key: "10" }], null)).toBe("10");
  });
  it("round-trips the copy and grouping in the URL without changing pagination", () => {
    const initial = new URLSearchParams("view=collection&offset=25&sort=oldest");
    const next = shelfSelectionParams(initial, "11", true);
    expect(next.get("copy")).toBe("11");
    expect(next.get("shelfOrder")).toBe("colour");
    expect(next.get("offset")).toBe("25");
    expect(next.get("sort")).toBe("oldest");
    expect(initial.has("copy")).toBe(false);
    const returned = new URLSearchParams(next.toString());
    expect(shelfCopyKey([{ key: "10" }, { key: "11" }], returned.get("copy"))).toBe("11");
  });
  it("clears only the presentation parameters when resetting the shelf", () => {
    const result = shelfSelectionParams(new URLSearchParams("view=collection&copy=11&shelfOrder=colour"), null, false);
    expect(result.toString()).toBe("view=collection");
  });
});
