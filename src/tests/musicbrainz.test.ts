import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  adaptAlbumSearch, adaptReleaseGroup, adaptRelease, adaptReleasePage, adaptReleaseDetail,
  buildAlbumQuery, communityAlbums, searchAlbums, getAlbum, getReleases, getRelease, CatalogueError,
  shouldRetryCatalogue, catalogueRetryDelay,
} from "../features/catalogue/services/musicbrainz";
import { getCoverArtUrl } from "../features/catalogue/services/coverArt";

const groupId = "12345678-1234-1234-1234-123456789abc";
const releaseId = "abcdef01-1234-1234-1234-123456789abc";
const artistA = "22222222-2222-4222-8222-222222222222";
const artistB = "33333333-3333-4333-8333-333333333333";
const credits = [{ id: artistA, name: "Artist A", joinPhrase: " & " }, { id: artistB, name: "Artist B", joinPhrase: "" }];
const group = {
  id: groupId, title: "Test Album", "primary-type": "Album", "first-release-date": "2007-10-10",
  "artist-credit": [{ name: "Artist A", artist: { id: artistA }, joinphrase: " & " }, { artist: { id: artistB, name: "Artist B" } }],
  genres: [{ name: "rock" }],
};
const edition = {
  id: releaseId, title: "Test Album", date: "2007", country: "GB", status: "Official",
  media: [
    { position: 1, format: "12\" Vinyl", tracks: [{ position: 1, number: "A1", title: "First", length: 240123 }] },
    { position: 2, format: "12\" Vinyl", tracks: [{ recording: { title: "Second", length: 61000 } }, { title: "Unknown duration" }] },
  ],
  "label-info": [{ label: { name: "Test Label" }, "catalog-number": "TEST01" }, { label: { name: "Test Label" }, "catalog-number": "TEST01" }],
};

beforeEach(() => {
  vi.stubEnv("VITE_CATALOGUE_SEARCH_BASE_URL", "");
  vi.stubEnv("VITE_CATALOGUE_DETAIL_BASE_URL", "");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("MusicBrainz adapters", () => {
  it("accepts a partial community page and the completed ranking from the same endpoint", async () => {
    vi.stubEnv("VITE_CATALOGUE_SEARCH_BASE_URL", "/api/v1/catalogue");
    const row = { ...group, rating: { value: 4.5, votes: 50 } };
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ data: [row], meta: { available: true, partial: true, offset: 0, limit: 10, total: 1 } }))
      .mockResolvedValueOnce(Response.json({ data: [row, { ...row, id: releaseId }], meta: { available: true, partial: false, offset: 0, limit: 10, total: 2 } })));
    expect(await communityAlbums(1, "main", "recent")).toMatchObject({ available: true, partial: true, total: 1 });
    expect(await communityAlbums(1, "main", "recent")).toMatchObject({ available: true, partial: false, total: 2 });
  });
  it("uses the ranked page order and keeps ordinary search independent of those results", async () => {
    vi.stubEnv("VITE_CATALOGUE_SEARCH_BASE_URL", "/api/v1/catalogue");
    const external = { ...group, id: releaseId, title: "Outside the ranking" };
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ data: [{ ...group, rating: { value: 4.5, votes: 50 } }], meta: { available: true, offset: 10, limit: 10, total: 11 } }))
      .mockResolvedValueOnce(Response.json({ data: [external], meta: { offset: 0, limit: 10, total: 1 } }));
    vi.stubGlobal("fetch", fetch);
    expect(await communityAlbums(2, "main", "recent")).toMatchObject({ items: [{ id: groupId }], ratings: new Map([[groupId, { value: 4.5, votes: 50 }]]) });
    expect(await searchAlbums("Outside the ranking", 1)).toMatchObject({ items: [{ id: releaseId }] });
    expect(fetch.mock.calls.map(([url]) => String(url).split("?")[0])).toEqual(["/api/v1/catalogue/community-albums", "/api/v1/catalogue/search"]);
  });
  it("normalizes album metadata and joined artist credits", () => {
    expect(adaptReleaseGroup(group)).toEqual({
      album: { id: groupId, title: "Test Album", artist: "Artist A & Artist B", year: 2007, catalogue: "" },
      details: { type: "Album", genres: ["rock"], artistCredits: credits, relatedAlbumIds: [] },
    });
  });
  it("handles absent optional album metadata", () => {
    expect(adaptReleaseGroup({ id: groupId, title: "Minimal" })).toMatchObject({
      album: { artist: "Unknown artist", year: null }, details: { type: "Unknown", genres: [] },
    });
  });
  it("rejects malformed album identifiers", () => {
    expect(() => adaptReleaseGroup({ ...group, id: "invalid" })).toThrow(CatalogueError);
  });
  it("normalizes a paginated search result", () => {
    expect(adaptAlbumSearch({ count: 51, "release-groups": [group] })).toMatchObject({ total: 51, items: [{ id: groupId }] });
  });
  it("rejects invalid search payloads", () => {
    expect(() => adaptAlbumSearch({ count: -1, "release-groups": [] })).toThrow(CatalogueError);
    expect(() => adaptAlbumSearch({ count: 1 })).toThrow(CatalogueError);
  });
  it("deduplicates edition formats", () => {
    expect(adaptRelease(edition).formats).toEqual(['12" Vinyl']);
  });
  it("normalizes edition pagination", () => {
    expect(adaptReleasePage({ "release-count": 30, releases: [edition] })).toMatchObject({ total: 30, items: [{ id: releaseId }] });
  });
  it("rejects invalid edition pagination", () => {
    expect(() => adaptReleasePage({ "release-count": "30", releases: [] })).toThrow(CatalogueError);
  });
  it("preserves multiple media, vinyl positions, durations and missing data", () => {
    const detail = adaptReleaseDetail(edition);
    expect(detail.media).toHaveLength(2);
    expect(detail.media[0].tracks[0]).toMatchObject({ positionLabel: "A1", duration: "4:00", durationMs: 240123 });
    expect(detail.media[1].tracks[0]).toMatchObject({ number: 1, title: "Second", duration: "1:01" });
    expect(detail.media[1].tracks[1].duration).toBeUndefined();
    expect(detail.labels).toEqual(["Test Label"]);
    expect(detail.catalogueNumbers).toEqual(["TEST01"]);
  });
});

describe("Search query and artwork", () => {
  it("limits the default catalogue to official albums", () => {
    expect(buildAlbumQuery("  ", "all")).toBe("primarytype:album AND status:official");
    expect(buildAlbumQuery("  ")).toContain("NOT (secondarytype:live");
  });
  it("boosts artist matches and allows all album types", () => {
    expect(buildAlbumQuery("Radiohead")).toContain('artist:"Radiohead"^4');
    expect(buildAlbumQuery("Radiohead", "all")).not.toContain("secondarytype:live");
    expect(buildAlbumQuery("Sweeney Todd", "main", true)).toContain("primarytype:album OR secondarytype:soundtrack");
  });
  it("escapes quotes and backslashes in a search term", () => {
    const query = buildAlbumQuery(' A"B\\C ');
    expect(query).toContain('releasegroup:"A\\"B\\\\C"');
  });
  it("constructs artwork URLs for valid release groups", () => {
    expect(getCoverArtUrl(groupId.toUpperCase(), 500)).toBe(`https://coverartarchive.org/release-group/${groupId}/front-500`);
    expect(getCoverArtUrl(groupId)).toContain("/front-250");
  });
  it("does not construct remote artwork for mock or invalid IDs", () => {
    expect(getCoverArtUrl(1)).toBeNull();
    expect(getCoverArtUrl("invalid")).toBeNull();
  });
});

describe("Catalogue HTTP service (mocked transport)", () => {
  it("encodes search and page offset and forwards cancellation", async () => {
    vi.stubEnv("VITE_MUSICBRAINZ_BASE_URL", "/api/musicbrainz");
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ count: 51, "release-groups": [group] }));
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;
    await expect(searchAlbums("Artist A", 2, signal)).resolves.toMatchObject({ total: 51 });
    const [url, init] = fetchMock.mock.calls[0];
    const parsed = new URL(url, "http://localhost");
    expect(parsed.pathname).toBe("/api/musicbrainz/release-group");
    expect(parsed.searchParams.get("offset")).toBe("10");
    expect(parsed.searchParams.get("query")).toContain('artist:"Artist A"');
    expect(init?.signal).toBe(signal);
  });
  it("preserves the error status and reason on HTTP failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Rate limited" }, { status: 429 })));
    await expect(searchAlbums("album", 1)).rejects.toMatchObject({ status: 429, message: "Rate limited" });
  });
  it("rejects invalid arguments before performing a request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(searchAlbums("album", 0)).rejects.toBeInstanceOf(CatalogueError);
    await expect(getAlbum("invalid")).rejects.toBeInstanceOf(CatalogueError);
    await expect(getReleases(groupId, -1)).rejects.toBeInstanceOf(CatalogueError);
    await expect(getRelease("invalid")).rejects.toBeInstanceOf(CatalogueError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});


describe("Laravel catalogue search (opt-in)", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_CATALOGUE_SEARCH_BASE_URL", "/api/v1/catalogue");
  });

  it("preserves scope, pagination, mapping and cancellation", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({
      data: [group], meta: { total: 51, limit: 10, offset: 10, source: "cache", stale: false },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;
    await expect(searchAlbums("Artist A", 2, signal, "all")).resolves.toMatchObject({
      total: 51, items: [{ id: groupId, artist: "Artist A & Artist B" }],
    });
    const [url, init] = fetchMock.mock.calls[0];
    const parsed = new URL(url, "http://localhost");
    expect(parsed.pathname).toBe("/api/v1/catalogue/search");
    expect(parsed.searchParams.get("limit")).toBe("10");
    expect(parsed.searchParams.get("offset")).toBe("10");
    expect(parsed.searchParams.get("query")).toContain('artist:"Artist A"^4');
    expect(parsed.searchParams.get("query")).not.toContain("secondarytype:live");
    expect(init?.signal).toBe(signal);
  });

  it("preserves stale catalogue metadata from Laravel", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      data: [group], meta: { total: 1, limit: 10, offset: 0, source: "cache", stale: true },
    })));
    await expect(searchAlbums("Radiohead", 1)).resolves.toMatchObject({ total: 1, stale: true });
  });

  it("preserves nested API errors and does not retry through Node", async () => {
    const fetchMock = vi.fn(async () => Response.json({
      error: { code: "catalogue_unavailable", message: "Catalogue temporarily unavailable." },
    }, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(searchAlbums("Radiohead", 1)).rejects.toMatchObject({
      status: 503, message: "Catalogue temporarily unavailable.",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects malformed or mismatched pagination", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      data: [group], meta: { total: 51, limit: 10, offset: 20 },
    })));
    await expect(searchAlbums("Radiohead", 1)).rejects.toBeInstanceOf(CatalogueError);
  });

  it("keeps album detail on the existing proxy", async () => {
    vi.stubEnv("VITE_MUSICBRAINZ_BASE_URL", "/api/musicbrainz");
    const fetchMock = vi.fn(async (_url: string) => Response.json(group));
    vi.stubGlobal("fetch", fetchMock);
    await expect(getAlbum(groupId)).resolves.toMatchObject({ album: { id: groupId } });
    expect(fetchMock.mock.calls[0][0]).toContain(`/api/musicbrainz/release-group/${groupId}`);
  });
});

const catalogueAlbum = {
  mbid: groupId, title: "Test Album", first_release_date: "2007-10-10", primary_type: "Album",
  artists: [{ mbid: artistA, credited_name: "Artist A", name: "Canonical A", join_phrase: " & ", position: 0 },
    { mbid: artistB, credited_name: "Artist B", name: "Canonical B", join_phrase: "", position: 1 }],
  genres: [{ name: "rock", vote_count: 21 }, { name: "art rock", vote_count: 10 }],
};
const catalogueRelease = {
  mbid: releaseId, title: "Test Album", release_date: "2007", country: "GB", status: "Official",
  media: [
    { position: 1, format: "12\" Vinyl", tracks: [{ position: 1, number: "A1", title: "First", duration_ms: 240123, recording: { title: "Original", duration_ms: 239000 } }] },
    { position: 2, format: "12\" Vinyl", tracks: [{ position: 1, number: "B1", title: "Second", duration_ms: null, recording: { title: "Second", duration_ms: 61000 } }, { position: 2, number: "B2", title: "Unknown duration", duration_ms: null, recording: { title: "Unknown duration", duration_ms: null } }] },
  ],
  labels: [{ label: { name: "Test Label" }, catalogue_number: "TEST01" }, { label: { name: "Test Label" }, catalogue_number: "TEST 01" }, { label: null, catalogue_number: "0003" }],
};

describe("Laravel catalogue details (opt-in)", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_CATALOGUE_DETAIL_BASE_URL", "/api/v1/catalogue");
  });

  it("maps album metadata, credited names and ordered genres and forwards cancellation", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ data: catalogueAlbum }));
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;
    await expect(getAlbum(groupId, signal)).resolves.toEqual({
      album: { id: groupId, title: "Test Album", artist: "Artist A & Artist B", year: 2007, catalogue: "" },
      details: { type: "Album", genres: ["rock", "art rock"], artistCredits: credits, relatedAlbumIds: [] },
    });
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/v1/catalogue/albums/${groupId}?metadata=1`);
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(signal);
  });

  it("supports nullable album metadata and empty genres", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: { ...catalogueAlbum, first_release_date: null, primary_type: null, genres: [] } })));
    await expect(getAlbum(groupId)).resolves.toMatchObject({ album: { year: null }, details: { type: "Unknown", genres: [] } });
  });

  it("rejects unexpected album identifiers and missing relation arrays", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: { ...catalogueAlbum, mbid: releaseId } })));
    await expect(getAlbum(groupId)).rejects.toBeInstanceOf(CatalogueError);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: { ...catalogueAlbum, genres: null } })));
    await expect(getAlbum(groupId)).rejects.toBeInstanceOf(CatalogueError);
  });

  it("maps media, track lengths and catalogue numbers without losing unknown labels", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ data: catalogueRelease }));
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;
    const detail = await getRelease(releaseId, signal);
    expect(detail).toMatchObject({ id: releaseId, date: "2007", formats: ['12" Vinyl'], labels: ["Test Label"], catalogueNumbers: ["TEST01", "TEST 01", "0003"] });
    expect(detail.media).toHaveLength(2);
    expect(detail.media[0].tracks[0]).toMatchObject({ positionLabel: "A1", title: "First", durationMs: 240123, duration: "4:00" });
    expect(detail.media[1].tracks[0]).toMatchObject({ durationMs: 61000, duration: "1:01" });
    expect(detail.media[1].tracks[1].duration).toBeUndefined();
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/v1/catalogue/releases/${releaseId}?metadata=1`);
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(signal);
  });

  it("rejects unexpected release identifiers and missing tracklists", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: { ...catalogueRelease, mbid: groupId } })));
    await expect(getRelease(releaseId)).rejects.toBeInstanceOf(CatalogueError);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: { ...catalogueRelease, media: [{ position: 1 }] } })));
    await expect(getRelease(releaseId)).rejects.toBeInstanceOf(CatalogueError);
  });

  it("uses the actual next offset for a short page and forwards cancellation", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ data: [edition], meta: { total: 40, offset: 5, limit: 25, next_offset: 6, source: "cache", stale: false } }));
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;
    await expect(getReleases(groupId, 5, signal)).resolves.toMatchObject({ total: 40, items: [{ id: releaseId }], nextOffset: 6 });
    const [url, init] = fetchMock.mock.calls[0];
    const parsed = new URL(url, "http://localhost");
    expect(parsed.pathname).toBe(`/api/v1/catalogue/albums/${groupId}/releases`);
    expect(parsed.searchParams.get("offset")).toBe("5");
    expect(parsed.searchParams.get("limit")).toBe("25");
    expect(init?.signal).toBe(signal);
  });

  it("handles final and empty pages and the maximum offset", async () => {
    for (const [offset, total, data] of [[39, 40, [edition]], [0, 0, []], [10000, 10010, [edition]]] as const) {
      vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data, meta: { total, offset, limit: 25, next_offset: null } })));
      await expect(getReleases(groupId, offset)).resolves.toMatchObject({ total, nextOffset: null });
    }
  });

  it("rejects pagination that skips rows, repeats an offset or has the wrong limit", async () => {
    for (const meta of [{ total: 40, offset: 5, limit: 25, next_offset: 30 }, { total: 40, offset: 5, limit: 25, next_offset: 5 }, { total: 40, offset: 5, limit: 10, next_offset: 6 }]) {
      vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: [edition], meta })));
      await expect(getReleases(groupId, 5)).rejects.toBeInstanceOf(CatalogueError);
    }
  });

  it("preserves safe API errors without retrying through Node", async () => {
    const fetchMock = vi.fn(async () => Response.json({ error: { code: "catalogue_unavailable", message: "Catalogue temporarily unavailable." } }, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(getAlbum(groupId)).rejects.toMatchObject({ status: 503, message: "Catalogue temporarily unavailable." });
    await expect(getRelease(releaseId)).rejects.toMatchObject({ status: 503 });
    await expect(getReleases(groupId, 0)).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not migrate search when only detail opt-in is enabled", async () => {
    vi.stubEnv("VITE_MUSICBRAINZ_BASE_URL", "/api/musicbrainz");
    const fetchMock = vi.fn(async (_url: string) => Response.json({ count: 1, "release-groups": [group] }));
    vi.stubGlobal("fetch", fetchMock);
    await searchAlbums("Test Album", 1);
    expect(fetchMock.mock.calls[0][0]).toContain("/api/musicbrainz/release-group?");
  });
});

it("keeps edition browse and detail on Node without detail opt-in", async () => {
  vi.stubEnv("VITE_MUSICBRAINZ_BASE_URL", "/api/musicbrainz");
  const fetchMock = vi.fn(async (url: string) => Response.json(url.includes("/release?") ? { "release-count": 40, releases: [edition] } : edition));
  vi.stubGlobal("fetch", fetchMock);
  await expect(getReleases(groupId, 5)).resolves.toMatchObject({ total: 40, nextOffset: 6 });
  await expect(getRelease(releaseId)).resolves.toMatchObject({ id: releaseId, labels: ["Test Label"] });
  expect(fetchMock.mock.calls[0][0]).toContain("/api/musicbrainz/release?");
  expect(fetchMock.mock.calls[1][0]).toContain(`/api/musicbrainz/release/${releaseId}`);
});


describe("Catalogue retry policy", () => {
  it("reads the Laravel Retry-After header and allows only one retry", async () => {
    vi.stubEnv("VITE_CATALOGUE_DETAIL_BASE_URL", "/api/v1/catalogue");
    const fetchMock = vi.fn(async () => Response.json({}, { status: 503, headers: { "Retry-After": "8" } }));
    vi.stubGlobal("fetch", fetchMock);
    const error = await getAlbum(groupId).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ status: 503, retryAfterMs: 8000 });
    expect(shouldRetryCatalogue(0, error)).toBe(true);
    expect(shouldRetryCatalogue(1, error)).toBe(false);
    expect(catalogueRetryDelay(0, error)).toBe(8250);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses the Laravel rate-limit hint for a manual retry only", async () => {
    vi.stubEnv("VITE_CATALOGUE_DETAIL_BASE_URL", "/api/v1/catalogue");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 429, headers: { "Retry-After": "12" } })));

    const error = await getAlbum(groupId).catch((failure: unknown) => failure);
    expect(error).toMatchObject({ status: 429, retryAfterMs: 12000 });
    expect(shouldRetryCatalogue(0, error)).toBe(false);
  });

  it("does not retry permanent errors, unknown delays or delays above 30 seconds", () => {
    for (const error of [new CatalogueError("missing", 404, 2000), new CatalogueError("busy", 503), new CatalogueError("busy", 503, 60_000), new CatalogueError("busy", 503, Infinity), new Error("network")]) {
      expect(shouldRetryCatalogue(0, error)).toBe(false);
    }
  });

  it("ignores legacy Node retry hints", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 503, headers: { "Retry-After": "2" } })));
    const error = await getAlbum(groupId).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ status: 503, retryAfterMs: undefined });
    expect(shouldRetryCatalogue(0, error)).toBe(false);
  });
});

describe("Explicit local catalogue", () => {
  it("uses literal search with its own scope and pagination", async () => {
    vi.stubEnv("VITE_CATALOGUE_SEARCH_BASE_URL", "/api/v1/catalogue");
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({
      data: [group], meta: { total: 11, limit: 10, offset: 10, source: "local", partial: true, stale: false },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;
    await expect(searchAlbums("Artist A", 2, signal, "all", "local", "artist")).resolves.toMatchObject({ total: 11, items: [{ id: groupId }] });
    const [url, init] = fetchMock.mock.calls[0];
    const parsed = new URL(url, "http://localhost");
    expect(parsed.pathname).toBe("/api/v1/catalogue/local-search");
    expect(parsed.searchParams.get("query")).toBe("Artist A");
    expect(parsed.searchParams.get("scope")).toBe("all");
    expect(parsed.searchParams.get("offset")).toBe("10");
    expect(parsed.searchParams.get("sort")).toBe("artist");
    expect(init?.signal).toBe(signal);
  });
  it("does not try a local API in a standalone deployment", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(searchAlbums("Album", 1, undefined, "main", "local")).rejects.toBeInstanceOf(CatalogueError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("rejects local responses that do not identify their partial source", async () => {
    vi.stubEnv("VITE_CATALOGUE_SEARCH_BASE_URL", "/api/v1/catalogue");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: [], meta: { total: 0, limit: 10, offset: 0, source: "local" } })));
    await expect(searchAlbums("Album", 1, undefined, "main", "local")).rejects.toBeInstanceOf(CatalogueError);
  });
});
