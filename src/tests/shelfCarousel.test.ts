import { describe, expect, it } from "vitest";
import { shelfDistance, shelfNeighbourPages, shelfPageOffset, shelfPhaseOffset, shelfScrollTarget, shelfTrackPosition, shelfTrackSample, shelfWrap } from "../features/library/shelfCarousel";

describe("collection carousel", () => {
  it("crosses the ends of a 20-copy shelf during native scrolling in both directions", () => {
    const total = 20;
    for (const step of [118, 168]) {
      const sequence = (start: number, direction: number) => {
        const { top, anchor } = shelfTrackPosition(start, step);
        return [0, 1, 2, 3].map(i => shelfWrap(Math.round(shelfTrackSample(top + i * direction * step, step, anchor).phase), total));
      };
      expect(sequence(18, 1)).toEqual([18, 19, 0, 1]);
      expect(sequence(1, -1)).toEqual([1, 0, 19, 18]);
      expect(shelfScrollTarget(0, 19, total)).toBe(20);
      expect(shelfScrollTarget(19, 0, total)).toBe(-1);
    }
  });

  it("recenters without changing position or direction through multiple laps", () => {
    for (const step of [118, 168]) for (const direction of [-1, 1]) {
      let { top, anchor } = shelfTrackPosition(0, step);
      let resets = 0;
      for (let frame = 1; frame <= 180; frame++) {
        top += step * .25 * direction;
        const sample = shelfTrackSample(top, step, anchor);
        expect(sample.phase).toBe(frame * .25 * direction);
        if (!sample.recenter) continue;
        ({ top, anchor } = sample.recenter);
        expect(shelfTrackSample(top, step, anchor).phase).toBe(sample.phase);
        resets++;
      }
      expect(resets).toBeGreaterThanOrEqual(2);
    }
  });
  it("goes from first to last and back with a one-slot displacement", () => {
    const total = 53;
    const last = shelfWrap(-1, total);
    expect(last).toBe(52);
    expect(shelfDistance(last, 0, total)).toBe(-1);
    expect(shelfWrap(last + 1, total)).toBe(0);
    expect(shelfDistance(0, last, total)).toBe(1);
    expect(shelfNeighbourPages(0, total, 25, 0)).toEqual([25, 50]);
    expect(shelfNeighbourPages(last, total, 25, 50)).toEqual([25, 0]);
  });

  it("crosses page boundaries without wrapping early", () => {
    expect(shelfWrap(24 + 1, 53)).toBe(25);
    expect(shelfPageOffset(25, 25)).toBe(25);
    expect(shelfPageOffset(shelfWrap(25 - 1, 53), 25)).toBe(0);
    expect(shelfNeighbourPages(24, 53, 25, 0)).toEqual([25]);
    expect(shelfNeighbourPages(21, 53, 25, 0)).toEqual([25]);
    expect(shelfNeighbourPages(3, 53, 25, 0)).toEqual([50]);
  });

  it("uses the same fractional positions for ordinary and wrapped movement", () => {
    for (const direction of [-1, 1]) {
      const start = direction === 1 ? 19 : 0;
      for (const step of [0, .25, .5, .75, 1]) {
        const distance = (from: number) => {
          const phase = from + step * direction;
          const selected = shelfWrap(Math.round(phase), 20);
          const incoming = shelfWrap(from + direction, 20);
          return shelfDistance(incoming, selected, 20, direction) - shelfPhaseOffset(phase, selected, 20);
        };
        expect(distance(start)).toBe(distance(11));
      }
    }
    expect(shelfScrollTarget(1, 0, 2, -1)).toBe(-1);
    expect(shelfScrollTarget(1, 0, 2, 1)).toBe(1);
  });

  it("keeps a single slot for each copy, including small collections", () => {
    expect(shelfNeighbourPages(0, 0, 25, 0)).toEqual([]);
    expect(shelfNeighbourPages(0, 1, 25, 0)).toEqual([]);
    expect(shelfWrap(-1, 1)).toBe(0);
    expect([0, 1, 2].map(index => shelfDistance(index, 0, 3))).toEqual([0, 1, -1]);
  });
});
