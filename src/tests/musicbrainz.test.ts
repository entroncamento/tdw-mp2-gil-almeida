import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  adaptAlbumSearch, adaptReleaseGroup, adaptRelease, adaptReleasePage, adaptReleaseDetail,
  buildAlbumQuery, searchAlbums, getAlbum, getReleases, getRelease, CatalogueError,
} from "../features/catalogue/services/musicbrainz";
import { getCoverArtUrl } from "../features/catalogue/services/coverArt";

const groupId = "12345678-1234-1234-1234-123456789abc";
const releaseId = "abcdef01-1234-1234-1234-123456789abc";
const group = {
  id: groupId, title: "Test Album", "primary-type": "Album", "first-release-date": "2007-10-10",
  "artist-credit": [{ name: "Artist A", joinphrase: " & " }, { artist: { name: "Artist B" } }],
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
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("MusicBrainz adapters", () => {
  it("normalizes album metadata and joined artist credits", () => {
    expect(adaptReleaseGroup(group)).toEqual({
      album: { id: groupId, title: "Test Album", artist: "Artist A & Artist B", year: 2007, catalogue: "" },
      details: { type: "Album", genres: ["rock"], relatedAlbumIds: [] },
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
    expect(buildAlbumQuery("  ")).toContain("AND NOT (secondarytype:live");
  });
  it("boosts artist matches and allows all album types", () => {
    expect(buildAlbumQuery("Radiohead")).toContain('artist:"Radiohead"^4');
    expect(buildAlbumQuery("Radiohead", "all")).not.toContain("secondarytype:");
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
    expect(parsed.searchParams.get("query")).not.toContain("secondarytype:");
    expect(init?.signal).toBe(signal);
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
