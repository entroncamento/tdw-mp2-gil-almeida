import { describe, expect, it } from "vitest";
import { dominantSpineColour, neutralSpine } from "../features/library/spineArtwork";
import { spineInk } from "../features/library/shelf";

describe("generated shelf spines", () => {
  it("uses blue artwork despite neutral scan bands and transparent pixels", () => {
    const pixels = new Uint8ClampedArray([
      ...Array(30).fill([18, 19, 20, 255]).flat(),
      ...Array(30).fill([245, 245, 244, 255]).flat(),
      ...Array(25).fill([32, 73, 153, 255]).flat(),
      ...Array(40).fill([125, 27, 21, 0]).flat(),
    ]);
    const colour = dominantSpineColour(pixels);
    expect(colour).toBe("#204999");
    expect(spineInk(colour)).toBe("#ffffff");
  });

  it("uses a readable neutral fallback without sufficient colour", () => {
    const colour = dominantSpineColour(new Uint8ClampedArray([240, 240, 240, 255, 90, 133, 216, 0]));
    expect(colour).toBe(neutralSpine);
    expect(spineInk(colour)).toBe("#ffffff");
    expect(spineInk("#9bbfd1")).toBe("#000000");
  });
});
