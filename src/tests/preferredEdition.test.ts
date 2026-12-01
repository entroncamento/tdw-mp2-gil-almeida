import { describe, expect, it } from "vitest";
import { preferredEdition, resolveEdition } from "../features/albums/preferredEdition";
import type { ReleaseSummary } from "../types/album";

const edition = (id: string, overrides: Partial<ReleaseSummary> = {}): ReleaseSummary => ({
  id, title: "In Rainbows", date: "2007-12-31", country: "XE", status: "Official", formats: ["CD"], disambiguation: "", ...overrides,
});

describe("preferred physical edition", () => {
  it("prefers an official CD over the first promotional release", () => {
    expect(preferredEdition([edition("promo", {status: "Promotion"}), edition("standard")], "In Rainbows", 2007)?.id).toBe("standard");
  });
  it("prefers the standard album over deluxe and anniversary editions", () => {
    expect(preferredEdition([edition("deluxe", {title: "In Rainbows (Deluxe)"}), edition("anniversary", {disambiguation: "Anniversary edition"}), edition("standard")], "In Rainbows", 2007)?.id).toBe("standard");
  });
  it("prefers a CD over an otherwise equivalent digital or vinyl release", () => {
    expect(preferredEdition([edition("digital", {formats: ["Digital Media"]}), edition("vinyl", {formats: ["12\" Vinyl"]}), edition("cd")], "In Rainbows", 2007)?.id).toBe("cd");
  });
  it("does not prefer a promotional CD over an official digital edition", () => {
    expect(preferredEdition([edition("promo", {status: "Promotion"}), edition("digital", {formats: ["Digital Media"]})], "In Rainbows", 2007)?.id).toBe("digital");
  });
  it("prefers a known date near the original album year", () => {
    expect(preferredEdition([edition("unknown", {date: ""}), edition("later", {date: "2020"}), edition("original", {date: "2007"})], "In Rainbows", 2007)?.id).toBe("original");
  });
  it("keeps the original order when the available metadata ties", () => {
    expect(preferredEdition([edition("a"), edition("b", {country: "CA"})], "In Rainbows", null)?.id).toBe("a");
  });
  it("preserves a manual selection even if it is promotional", () => {
    expect(resolveEdition([edition("promo", {status: "Promotion"}), edition("standard")], "promo", "In Rainbows", 2007)?.id).toBe("promo");
  });
  it("falls back to available releases and handles an empty page", () => {
    expect(resolveEdition([edition("only", {formats: ["Digital Media"]})], "missing", "In Rainbows", 2007)?.id).toBe("only");
    expect(preferredEdition([], "In Rainbows", 2007)).toBeUndefined();
  });
});
