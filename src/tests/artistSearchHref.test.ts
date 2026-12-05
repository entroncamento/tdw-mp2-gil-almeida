import { describe, expect, it } from "vitest";
import { artistSearchHref } from "../features/catalogue/artistSearchHref";

describe("artist search navigation", () => {
  it("starts a new catalogue query", () => {
    expect(artistSearchHref(" Radiohead ")).toBe("/?q=Radiohead");
  });
  it("preserves punctuation and accents without introducing URL parameters", () => {
    const url = new URL(artistSearchHref("Björk & friends #1"), "https://example.test");
    expect(url.searchParams.get("q")).toBe("Björk & friends #1");
    expect([...url.searchParams.keys()]).toEqual(["q"]);
    expect(url.hash).toBe("");
  });
  it("bounds the query and handles empty credits", () => {
    expect(new URL(artistSearchHref("x".repeat(130)), "https://example.test").searchParams.get("q")).toHaveLength(120);
    expect(artistSearchHref(" ")).toBe("/");
  });
});
