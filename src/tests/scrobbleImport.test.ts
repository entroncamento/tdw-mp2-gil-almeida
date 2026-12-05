import { afterEach, expect, it, vi } from "vitest";
import { runScrobbleImport, type ImportProgress } from "../features/archive/runScrobbleImport";
import { LibraryError } from "../features/library/libraryApi";

afterEach(() => vi.useRealTimers());

it("processes a full 228,208-row CSV, including extra columns, in paced requests", async () => {
  vi.useFakeTimers();
  const total = 228_208;
  const padding = "x".repeat(132);
  const file = new Blob(["artist,album,track,timestamp,datetime_utc,recording_mbid\n",
    Array.from({ length: total }, (_, index) => `Sweet Trip,Velocity : Design : Comfort,Dsco,${1700000000 + index},2023-11-14T22:13:20Z,${padding}\n`).join("")]);
  expect(file.size).toBeGreaterThan(44_000_000);
  let latest: ImportProgress | undefined;
  let sent = 0, requests = 0, previous = -Infinity;
  const result = runScrobbleImport(file, async rows => {
    expect(Date.now() - previous).toBeGreaterThanOrEqual(2200);
    previous = Date.now();
    expect(rows.length).toBeLessThanOrEqual(200);
    expect(rows[0].uts).toBe(1700000000 + sent);
    sent += rows.length;
    requests++;
    return { imported: rows.length, skipped: 0 };
  }, new AbortController().signal, counts => { latest = counts; });
  await vi.runAllTimersAsync();
  await result;
  expect(requests).toBe(1142);
  expect(latest).toEqual({ imported: total, skipped: 0, rejected: 0 });
}, 20_000);

it("honors Retry-After and resumes after a lost response without duplicates", async () => {
  vi.useFakeTimers();
  const csv = new Blob(["artist,track,timestamp\n", Array.from({ length: 201 }, (_, i) => `Sweet Trip,Dsco,${1700000000 + i}\n`).join(""), "Sweet Trip,,oops\n"]);
  const saved = new Set<number>();
  const delays: number[] = [];
  let calls = 0, limitedAt = 0, latest: ImportProgress | undefined;
  async function send(rows: { uts: number }[]) {
    if (++calls === 1) { limitedAt = Date.now(); throw new LibraryError(429, "Wait", undefined, 7); }
    if (calls === 2) expect(Date.now() - limitedAt).toBeGreaterThanOrEqual(7000);
    const before = saved.size;
    for (const row of rows) saved.add(row.uts);
    if (calls === 2) throw new Error("Response lost");
    const imported = saved.size - before;
    return { imported, skipped: rows.length - imported };
  }
  const run = () => runScrobbleImport(csv, send, new AbortController().signal, (counts, delay) => {
    if (delay) delays.push(delay);
    latest = counts;
  });
  const failed = expect(run()).rejects.toThrow("Response lost");
  await vi.runAllTimersAsync();
  await failed;
  const resumed = run();
  await vi.runAllTimersAsync();
  await resumed;
  expect(delays).toEqual([7]);
  expect(latest).toEqual({ imported: 1, skipped: 200, rejected: 1 });
  expect(saved.size).toBe(201);
});

it("resumes after the confirmed records, including previously rejected rows", async () => {
  vi.useFakeTimers();
  const file = new Blob(["artist,track,timestamp\nSweet Trip,Dsco,1700000000\nSweet Trip,,invalid\nSweet Trip,Dsco,1700000001\n"]);
  const save = vi.fn(async (_progress: ImportProgress) => {});
  const result = runScrobbleImport(file, async rows => {
    expect(rows.map(row => row.uts)).toEqual([1700000001]);
    return { imported: 0, skipped: 1 };
  }, new AbortController().signal, () => {}, { progress: { imported: 1, skipped: 0, rejected: 1 }, save });
  await vi.runAllTimersAsync();
  await result;
  expect(save).toHaveBeenCalledExactlyOnceWith({ imported: 1, skipped: 1, rejected: 1 });
});
