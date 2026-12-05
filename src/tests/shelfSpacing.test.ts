import { describe, expect, it } from "vitest";
import { shelfDistance } from "../features/library/shelfCarousel";
import { shelfPose, shelfStride, shelfTranslation } from "../features/library/shelfSpacing";

describe("diagonal jewel case spacing", () => {
  it.each([[900, 650, 510, false], [390, 335, 280.8, true]] as const)(
    "keeps the active case centred and brings both neighbours into the scene at width %s",
    (sceneWidth, sceneHeight, width, mobile) => {
      const stride = shelfStride(width, mobile);
      expect(shelfTranslation(0, mobile, stride)).toEqual({ x: 0, y: 0 });
      expect(shelfPose(0, mobile).scale).toBe(1);
      expect(.47 * width).toBeLessThan(sceneWidth / 2);
      expect(.4 * width + 36).toBeLessThan(sceneHeight / 2);
      for (const distance of [-1, 1]) {
        const { x, y } = shelfTranslation(distance, mobile, stride);
        const projection = 1300 / (1300 - shelfPose(distance, mobile).z);
        expect(Math.abs(x * projection)).toBeLessThan(sceneWidth / 2);
        expect(Math.abs(y * projection)).toBeLessThan(sceneHeight / 2);
      }
    },
  );

  it.each([false, true])("grows and turns the incoming disc continuously in both directions (mobile: %s)", mobile => {
    for (const direction of [-1, 1]) {
      const positions = [0, .25, .49, .5, .51, .75, 1];
      const motion = (from: number, incoming: number) => positions.map(progress => {
        const distance = shelfDistance(incoming, from + progress * direction, 20, direction);
        return shelfPose(distance, mobile);
      });
      const ordinary = motion(11, 11 + direction);
      const wrapped = direction === 1 ? motion(19, 0) : motion(0, 19);
      for (let frame = 0; frame < ordinary.length; frame++) {
        expect(wrapped[frame].scale).toBeCloseTo(ordinary[frame].scale);
        expect(wrapped[frame].ry).toBeCloseTo(ordinary[frame].ry);
        if (frame) expect(ordinary[frame].scale).toBeGreaterThan(ordinary[frame - 1].scale);
      }
      expect(ordinary[2].scale).toBeGreaterThan(ordinary[0].scale);
      expect(Math.abs(ordinary[2].ry - ordinary[6].ry)).toBeLessThan(Math.abs(ordinary[0].ry - ordinary[6].ry));
    }
  });
});
