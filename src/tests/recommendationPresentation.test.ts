import { describe, expect, it } from "vitest";
import { recommendationActions, recommendationSections, type RecommendationStatus } from "../features/library/recommendationPresentation";

const record = (id: number, status: RecommendationStatus) => ({ id, status });

describe("record handoff presentation", () => {
  it("puts new recommendations first without changing the order within each section", () => {
    const items = [record(1,"listened"), record(2,"pending"), record(3,"saved"), record(4,"pending"), record(5,"dismissed")];
    expect(recommendationSections(items).map(section => [section.status, section.items.map(item => item.id)])).toEqual([
      ["pending",[2,4]], ["saved",[3]], ["listened",[1]], ["dismissed",[5]],
    ]);
    expect(items.map(item => item.id)).toEqual([1,2,3,4,5]);
  });
  it("omits empty sections", () => {
    expect(recommendationSections([])).toEqual([]);
    expect(recommendationSections([record(1,"saved")]).map(section => section.status)).toEqual(["saved"]);
  });
  it("allows all actions on pending recommendations", () => {
    expect(recommendationActions("pending")).toEqual({save:true,listen:true,dismiss:true});
  });
  it("preserves saving again and listening for saved records", () => {
    expect(recommendationActions("saved")).toEqual({save:true,listen:true,dismiss:false});
  });
  it("allows repeat listening but no save or dismissal on listened records", () => {
    expect(recommendationActions("listened")).toEqual({save:false,listen:true,dismiss:false});
  });
  it("makes dismissed records read-only", () => {
    expect(recommendationActions("dismissed")).toEqual({save:false,listen:false,dismiss:false});
  });
});
