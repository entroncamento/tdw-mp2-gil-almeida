import { describe, expect, it } from "vitest";
import { shelfColour, shelfIndex, spineInk } from "../features/library/shelf";
describe("collection shelf", () => {
  it("assigns stable colours per album", () => { expect(shelfColour("album-a")).toBe(shelfColour("album-a")); expect(shelfColour("album-a")).toMatch(/^#[a-f0-9]{6}$/i); });
  it("chooses a legible foreground at luminance extremes", () => { expect(spineInk("#ffffff")).toBe("#000000"); expect(spineInk("#000000")).toBe("#ffffff"); });
  it("selects a specific copy even when albums repeat", () => { expect(shelfIndex([{key:"1"},{key:"2"}], "2")).toBe(1); });
  it("falls back when the selected copy disappears", () => { expect(shelfIndex([{key:"1"}], "2")).toBe(0); expect(shelfIndex([], null)).toBe(0); });
});
