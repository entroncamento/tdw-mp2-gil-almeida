import { describe, expect, it } from "vitest";
import { batches, parseScrobbles, priceToCents } from "../features/archive/studioPresentation";
import { archiveTab } from "../features/archive/archivePresentation";

const row = { artist: " Radiohead ", track: "Nude", album: "In Rainbows", uts: 1735732800 };
describe("Archive studio", () => {
  it("parses JSON and NDJSON preserving repeated track timestamps", () => {
    const rows = [row, { ...row, uts: row.uts + 1 }];
    expect(parseScrobbles(JSON.stringify(rows))).toEqual(rows.map(item => ({ ...item, artist: "Radiohead" })));
    expect(parseScrobbles(rows.map(item => JSON.stringify(item)).join("\n"))).toHaveLength(2);
  });
  it("parses quoted CSV and explicit timezones", () => {
    expect(parseScrobbles('artist,album,track,timestamp\r\n"A, B","Album ""quote""","T",2025-01-01T12:00:00Z')).toEqual([{artist:"A, B", album:'Album "quote"', track:"T", uts:1735732800}]);
    expect(() => parseScrobbles('artist,track,date\nA,T,2025-01-01')).toThrow();
    expect(() => parseScrobbles('artist,track,uts\nA,"T,1735732800')).toThrow();
  });
  it("normalizes missing album metadata without guessing", () => {
    expect(parseScrobbles(JSON.stringify([{ artist: "A", track: "T", uts: row.uts }]))[0].album).toBeNull();
  });
  it("rejects malformed or future scrobbles", () => {
    expect(() => parseScrobbles(JSON.stringify([{ ...row, uts: -1 }]))).toThrow();
    expect(() => parseScrobbles(JSON.stringify([{ ...row, artist: " " }]))).toThrow();
    expect(() => parseScrobbles(JSON.stringify([{ ...row, uts: Math.floor(Date.now()/1000) + 3600 }]))).toThrow();
    expect(() => parseScrobbles("[]")).toThrow();
  });
  it("stores purchase prices as exact minor units", () => {
    expect(priceToCents("7,74")).toBe(774);
    expect(priceToCents("0")).toBe(0);
    expect(priceToCents("12.9")).toBe(1290);
    expect(priceToCents("")).toBeNull();
  });
  it("rejects invalid prices", () => {
    for (const value of ["-1", "12.345", "NaN", "1000000.01", "3e2"]) expect(() => priceToCents(value)).toThrow();
  });
  it("splits files into bounded batches without dropping data", () => {
    const values = Array.from({ length: 401 }, (_, i) => i);
    const parts = batches(values);
    expect(parts.map(part => part.length)).toEqual([200, 200, 1]);
    expect(parts.flat()).toEqual(values);
    expect(() => batches(values, 0)).toThrow();
  });
  it("accepts all new archive tabs and preserves old fallback", () => {
    expect(archiveTab("yearbook")).toBe("yearbook");
    for (const tab of ["passport", "sessions", "maps", "challenges", "import"]) expect(archiveTab(tab)).toBe("diary");
    expect(archiveTab("unknown")).toBe("diary");
  });
});
