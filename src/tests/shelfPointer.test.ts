import { describe, expect, it } from "vitest";
import { shelfDistance } from "../features/library/shelfCarousel";
import { dampShelfPointer, shelfPointerVector, shelfPointerWeight } from "../features/library/useShelfPointer";

describe("shelf pointer motion", () => {
  it("limits diagonal input and gives nearby cases less motion", () => {
    const { x, y } = shelfPointerVector(1, 1);
    expect(Math.hypot(x, y)).toBeCloseTo(1);
    expect(shelfPointerWeight(0)).toBe(1);
    expect(shelfPointerWeight(-1)).toBe(shelfPointerWeight(1));
    expect(shelfPointerWeight(2)).toBeLessThan(shelfPointerWeight(1));
  });

  it("eases toward the pointer and returns to rest without overshoot", () => {
    const rest = { x: 0, y: 0 };
    const target = { x: 1, y: -.5 };
    const first = dampShelfPointer(rest, target, 16);
    expect(first.x).toBeGreaterThan(0);
    expect(first.x).toBeLessThan(1);
    expect(dampShelfPointer(first, rest, 16).x).toBeLessThan(first.x);
    let position = first;
    for (let frame = 0; frame < 60; frame++) position = dampShelfPointer(position, rest, 16);
    expect(position).toEqual(rest);
  });

  it("attenuates by the same amount during a step across the loop", () => {
    for (const fraction of [.25, .5, .75]) {
      expect(shelfPointerWeight(shelfDistance(0, 19 + fraction, 20)))
        .toBeCloseTo(shelfPointerWeight(shelfDistance(12, 11 + fraction, 20)));
      expect(shelfPointerWeight(shelfDistance(19, -fraction, 20)))
        .toBeCloseTo(shelfPointerWeight(shelfDistance(11, 12 - fraction, 20)));
    }
  });
});
