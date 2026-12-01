import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addCopy, decodeLibraryPage, deleteCopy, deleteListen, editCopy, getRating, isSessionError, listLibrary, logListen, setRating } from "../features/library/libraryApi";
import { friends, recommendations, respondRecommendation, sendRecommendation, suggestions } from "../features/library/socialApi";
const mbid = "6e335887-60ba-38f0-95af-fae7774336bf";
const album = { mbid, title: "In Rainbows", first_release_date: "2007-10-10", artists: [{ credited_name: "Radiohead", join_phrase: "" }] };
const date = "2026-11-30T12:00:00Z";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const empty = () => new Response(null, { status: 204 });
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); vi.stubGlobal("document", { cookie: "XSRF-TOKEN=abc%2Fdef%3D" }); });
afterEach(() => vi.unstubAllGlobals());
const page = (data: unknown[]) => ({ data, meta: { total: data.length, limit: 25, offset: 0, next_offset: null } });
describe("Completed personal archive and social client", () => {
  it("preserves source attribution, notes, and scores", () => {
    expect(decodeLibraryPage(page([{ album, added_at: date, recommended_by: "Friend", recommendation_id: 8 }]), "wishlist", 0).items[0]).toMatchObject({ detail: "Recommended by Friend", recommendationId: 8 });
    expect(decodeLibraryPage(page([{ album, score: 9, updated_at: date }]), "ratings", 0).items[0]).toMatchObject({ score: 9, detail: "9/10" });
    expect(decodeLibraryPage(page([{ id: 1, release: { album, title: "CD", media: [{ format: "CD" }] }, acquired_on: "2020-01-01", notes: "Gift", created_at: date }]), "collection", 0).items[0]).toMatchObject({ notes: "Gift", acquiredOn: "2020-01-01" });
  });
  it("encodes library filters before requesting a page", async () => {
    fetchMock.mockResolvedValueOnce(json(page([])));
    await listLibrary(7, "wishlist", 0, undefined, { source: "friend", sort: "rating", friend: "A & B" });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/library/wishlist?limit=25&offset=0&source=friend&sort=rating&friend=A+%26+B");
  });
  it("reads and updates ratings, validates score, and clears ratings", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { mbid, score: 9 } }));
    expect(await getRating(7, mbid)).toBe(9);
    await expect(setRating(7, mbid, 11)).rejects.toMatchObject({ status: 422 });
    fetchMock.mockResolvedValueOnce(empty()).mockResolvedValueOnce(json({ data: { mbid, score: 8 } })).mockResolvedValueOnce(empty()).mockResolvedValueOnce(empty());
    await setRating(7, mbid, 8); await setRating(7, mbid, null);
    expect(fetchMock.mock.calls[2][1]).toMatchObject({ method: "PUT", body: '{"score":8}' });
    expect(fetchMock.mock.calls[4][1]?.method).toBe("DELETE");
  });
  it("records a listen once and does not retry ambiguous failures", async () => {
    fetchMock.mockResolvedValueOnce(empty()).mockRejectedValueOnce(new Error("network"));
    await expect(logListen(7, mbid)).rejects.toThrow("network");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1]?.method).toBe("POST");
    expect(new Headers(fetchMock.mock.calls[1][1]?.headers).get("X-Rotation-Account")).toBe("7");
  });
  it("uses edition IDs and partial metadata for collection writes", async () => {
    fetchMock.mockResolvedValueOnce(empty()).mockResolvedValueOnce(json({}, 201)).mockResolvedValueOnce(empty()).mockResolvedValueOnce(json({})).mockResolvedValueOnce(empty()).mockResolvedValueOnce(empty()).mockResolvedValueOnce(empty()).mockResolvedValueOnce(empty());
    await addCopy(7, mbid, { notes: "CD", acquired_on: null }); await editCopy(7, "8", { notes: null }); await deleteCopy(7, "8"); await deleteListen(7, "9");
    expect(fetchMock.mock.calls[1][0]).toBe(`/api/v1/library/collection/releases/${mbid}`);
    expect(fetchMock.mock.calls[3][1]).toMatchObject({ method: "PATCH", body: '{"notes":null}' });
    expect(fetchMock.mock.calls[5][0]).toBe("/api/v1/library/collection/8");
    expect(fetchMock.mock.calls[7][0]).toBe("/api/v1/library/listening/9");
  });
  it("validates private friend and recommendation responses", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { items: [{ id: 1, name: "Friend", status: "accepted" }], next_offset: null } })).mockResolvedValueOnce(json({ data: { items: [{ id: 2, sender: "Friend", recipient: "Me", status: "pending", message: "Listen", album }], next_offset: null } }));
    expect((await friends(7, 0)).items[0].status).toBe("accepted");
    expect((await recommendations(7, "incoming", 0)).items[0].album.title).toBe("In Rainbows");
    expect(new Headers(fetchMock.mock.calls[1][1]?.headers).get("X-Rotation-Account")).toBe("7");
  });
  it("uses PUT to save and POST to log attributed listening", async () => {
    fetchMock.mockResolvedValueOnce(empty()).mockResolvedValueOnce(json({})).mockResolvedValueOnce(empty()).mockResolvedValueOnce(json({})).mockResolvedValueOnce(empty()).mockResolvedValueOnce(json({}));
    await sendRecommendation(7, 8, mbid, "Listen"); await respondRecommendation(7, 9, "save"); await respondRecommendation(7, 9, "listen");
    expect(fetchMock.mock.calls[1][1]?.body).toContain('"friendship_id":8');
    expect(fetchMock.mock.calls[3][1]?.method).toBe("PUT");
    expect(fetchMock.mock.calls[5][1]?.method).toBe("POST");
  });
  it("does not mistake a processed recommendation for an account switch", async () => {
    fetchMock.mockResolvedValueOnce(empty()).mockResolvedValueOnce(json({ error: { code: "social_conflict" } }, 409));
    try { await respondRecommendation(7, 9, "save"); throw new Error("Expected conflict"); } catch (error) { expect(error).toMatchObject({ status: 409 }); expect(isSessionError(error)).toBe(false); }
  });
  it("decodes local genre matches", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ album, matching_genres: 3 }] }));
    expect(await suggestions(7)).toEqual([{ album: { id: mbid, title: album.title, artist: "Radiohead", year: 2007, catalogue: "" }, matchingGenres: 3 }]);
  });
});
