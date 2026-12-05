import { describe, expect, it } from "vitest";
import { albumReturnPath } from "../types/navigation";
import { archiveTab, monthGrid, moveMonth, percentage } from "../features/archive/archivePresentation";

describe("archive presentation", () => {
  it("starts weeks on Monday", () => { expect(monthGrid("2026-11").slice(0, 7)).toEqual([null, null, null, null, null, null, "2026-11-01"]); });
  it("handles leap years", () => { expect(monthGrid("2024-02").slice(-1)[0]).toBe("2024-02-29"); });
  it("handles ordinary February", () => { expect(monthGrid("2026-02").slice(-1)[0]).toBe("2026-02-28"); });
  it("crosses calendar years", () => { expect(moveMonth("2026-12", 1)).toBe("2027-01"); expect(moveMonth("2026-01", -1)).toBe("2025-12"); });
  it("handles incomplete or empty catalogues", () => { expect(percentage(0, 0)).toBe(0); expect(percentage(2, 3)).toBe(67); expect(percentage(8, 3)).toBe(100); });
  it("allows local archive return paths without external redirects", () => { expect(albumReturnPath({ returnTo: "/archive?view=diary" })).toBe("/archive?view=diary"); expect(albumReturnPath({ returnTo: "/artists/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" })).toBe("/artists/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"); expect(albumReturnPath({ returnTo: "//evil.example" })).toBe("/"); });
  it("recognises only known archive tabs", () => { expect(archiveTab("dna")).toBe("dna"); for (const tab of [null, "invalid", "artists", "club"]) expect(archiveTab(tab)).toBe("diary"); });
});
