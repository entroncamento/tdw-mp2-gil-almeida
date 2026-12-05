import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addCopy, decodeLibraryPage, getSaved, listLibrary, logListen, setSaved, isSessionError } from "../features/library/libraryApi";
const mbid = "6e335887-60ba-38f0-95af-fae7774336bf";
const album = { mbid, title: "In Rainbows", first_release_date: "2007-10-10", artists: [{ credited_name: "Radiohead", join_phrase: "" }] };
const date = "2026-11-30T12:00:00Z";
const page = (data: unknown[]) => ({ data, meta: { total: data.length, limit: 25, offset: 0, next_offset: null } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const empty = () => new Response(null, { status: 204 });
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); vi.stubGlobal("document", { cookie: "XSRF-TOKEN=abc%2Fdef%3D" }); });
afterEach(() => vi.unstubAllGlobals());
describe("Personal library client", () => {
  it("maps wishlist metadata and uses a private account-bound request", async () => {
    fetchMock.mockResolvedValueOnce(json(page([{ added_at: date, album }])));
    expect(await listLibrary(7, "wishlist", 0)).toEqual({ items: [{ key: mbid, album: { id: mbid, title: album.title, artist: "Radiohead", year: 2007, catalogue: "" }, date, detail: "Saved by you" }], total: 1, nextOffset: null });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/library/wishlist?limit=25&offset=0");
    expect(options).toMatchObject({ credentials: "same-origin", cache: "no-store" });
    expect(new Headers(options?.headers).get("X-Rotation-Account")).toBe("7");
  });
  it("preserves separate listening events and collection copies", () => {
    const listening = decodeLibraryPage(page([1, 2].map(id => ({ id, album, listened_at: date }))), "listening", 0);
    expect(listening.items.map(item => item.key)).toEqual(["1", "2"]);
    const release = { title: album.title, album, media: [{ format: "CD" }], country: "XE", release_date: "2007" };
    const collection = decodeLibraryPage(page([3, 4].map(id => ({ id, release, created_at: date }))), "collection", 0);
    expect(collection.items.map(item => item.key)).toEqual(["3", "4"]);
    expect(collection.items[0].detail).toContain("CD");
    expect(collection.items[0].formats).toEqual(["CD"]);
  });
  it("rejects malformed pages and invalid next offsets", () => {
    expect(() => decodeLibraryPage({}, "wishlist", 0)).toThrow("Invalid library response");
    expect(() => decodeLibraryPage({ ...page([]), meta: { total: 1, limit: 25, offset: 0, next_offset: 0 } }, "wishlist", 0)).toThrow();
  });
  it("checks saved state without mutating it", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { mbid, saved: false } }));
    expect(await getSaved(7, mbid)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("bootstraps CSRF and sends account precondition on PUT and DELETE", async () => {
    fetchMock.mockResolvedValueOnce(empty()).mockResolvedValueOnce(json({ data: { mbid, saved: true } })).mockResolvedValueOnce(empty()).mockResolvedValueOnce(empty());
    await setSaved(7, mbid, true); await setSaved(7, mbid, false);
    expect(fetchMock.mock.calls[0][0]).toBe("/sanctum/csrf-cookie");
    for (const [index, method] of [[1, "PUT"], [3, "DELETE"]] as const) {
      const [url, options] = fetchMock.mock.calls[index];
      expect(url).toBe(`/api/v1/library/wishlist/${mbid}`);
      expect(options?.method).toBe(method);
      expect(new Headers(options?.headers).get("X-XSRF-TOKEN")).toBe("abc/def=");
      expect(new Headers(options?.headers).get("X-Rotation-Account")).toBe("7");
    }
  });
  it("does not write without a CSRF cookie or retry a failed write", async () => {
    vi.stubGlobal("document", { cookie: "" }); fetchMock.mockResolvedValueOnce(empty());
    await expect(setSaved(7, mbid, true)).rejects.toMatchObject({ status: 419 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.stubGlobal("document", { cookie: "XSRF-TOKEN=abc" });
    fetchMock.mockResolvedValueOnce(empty()).mockResolvedValueOnce(json({}, 503));
    await expect(setSaved(7, mbid, true)).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("sends the supplied attempt key and the same copy payload on a retry", async () => {
    const key = "a475a18c-e6e3-48ca-a52d-c7d1504113df";
    const metadata = { acquired_on: null, notes: "A copy" };
    fetchMock.mockResolvedValueOnce(empty()).mockRejectedValueOnce(new TypeError("Connection lost"));
    await expect(addCopy(7, mbid, metadata, key)).rejects.toThrow("Connection lost");
    fetchMock.mockResolvedValueOnce(empty()).mockResolvedValueOnce(json({}, 201));
    await addCopy(7, mbid, metadata, key);
    fetchMock.mockResolvedValueOnce(empty()).mockResolvedValueOnce(json({}, 201));
    await logListen(7, mbid, key);
    for (const index of [1, 3, 5]) {
      expect(new Headers(fetchMock.mock.calls[index][1]?.headers).get("Idempotency-Key")).toBe(key);
    }
    expect(fetchMock.mock.calls[1][1]?.body).toBe(fetchMock.mock.calls[3][1]?.body);
  });
  it("distinguishes a changed account from provider unavailability", async () => {
    fetchMock.mockResolvedValueOnce(json({}, 409));
    try { await listLibrary(7, "wishlist", 0); throw new Error("Expected rejection"); } catch (error) { expect(isSessionError(error)).toBe(true); }
    fetchMock.mockResolvedValueOnce(json({}, 503));
    try { await listLibrary(7, "wishlist", 0); throw new Error("Expected rejection"); } catch (error) { expect(isSessionError(error)).toBe(false); }
  });
});
