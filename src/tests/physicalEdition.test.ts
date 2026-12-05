import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findPhysicalEdition, physicalModel, resolvePhysicalEdition } from "../features/albums/physicalEdition";
import { editionArtworkQuery, parseEditionArtwork, type EditionArtwork } from "../features/catalogue/services/editionArtwork";
import type { ReleaseSummary } from "../types/album";

const edition = (number: number, formats = ["CD"]): ReleaseSummary => ({
  id: `aaaaaaaa-1111-4111-8111-${String(number).padStart(12, "0")}`,
  title: `Edition ${number}`, date: "2004", country: "PT", status: "Official", disambiguation: "", formats,
});
const first = edition(1);
const second = edition(2);
const third = edition(3);
const vinyl = edition(4, ["Vinyl"]);
const manifest = (...types: string[][]) => ({
  images: types.map((tags, index) => ({
    id: index + 1, image: `https://coverartarchive.org/release/${index + 1}.jpg`, approved: true, types: tags,
  })),
});
const scans = (...types: string[][]) => parseEditionArtwork(manifest(...types));
const signal = () => new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());

describe("Physical edition selection", () => {
  it("chooses six distinct approved scans over two and skips incompatible formats", async () => {
    const artwork = vi.fn(async (id: string) => id === first.id
      ? scans(["Front", "Booklet"], ["Back"])
      : scans(["Front"], ["Back"], ["Medium"], ["Booklet"], ["Tray"], ["Spine"]));
    const winner = await findPhysicalEdition(async () => ({ items: [first, vinyl, second], nextOffset: null }), artwork, signal());
    expect(winner).toBe(second);
    expect(artwork.mock.calls).toEqual([[first.id], [second.id]]);
  });

  it("breaks a scan-count tie by mapped texture coverage, then by catalogue order", async () => {
    const artwork = async (id: string) => id === first.id
      ? scans(["Front"], ["Spine"])
      : scans(["Front", "Back"], ["Medium"]);
    const winner = await findPhysicalEdition(async () => ({ items: [first, second, third], nextOffset: null }), artwork, signal());
    expect(winner).toBe(second);
  });

  it("finds a winner on the next page, reusing cached art and sharing it with the viewer", async () => {
    const client = new QueryClient();
    const fetch = vi.fn(async () => Response.json(manifest(["Front"], ["Back"], ["Medium"], ["Booklet"], ["Tray"], ["Spine"])));
    vi.stubGlobal("fetch", fetch);
    const page = vi.fn(async (offset: number) => offset === 0
      ? { items: [first], nextOffset: 25 }
      : { items: [second, first], nextOffset: null });
    try {
      client.setQueryData(editionArtworkQuery(first.id).queryKey, scans(["Front"], ["Back"]));
      const artwork = (id: string) => client.fetchQuery(editionArtworkQuery(id));
      expect(await findPhysicalEdition(page, artwork, signal())).toBe(second);
      expect(page.mock.calls).toEqual([[0], [25]]);
      expect((await artwork(second.id)).scans).toHaveLength(6);
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally {
      client.clear();
    }
  });

  it("keeps a manual choice ahead of the winner and preserves the default without confirmed scans", async () => {
    const artwork = async (id: string): Promise<EditionArtwork> => {
      if (id === first.id) throw new Error("Cover Art Archive unavailable");
      return scans();
    };
    const ranked = await findPhysicalEdition(async () => ({ items: [first, second], nextOffset: null }), artwork, signal());
    expect(ranked).toBeNull();
    expect(resolvePhysicalEdition(null, ranked, first)).toBe(first);
    expect(resolvePhysicalEdition(first, second, third)).toBe(first);
    expect(resolvePhysicalEdition(vinyl, second, third)).toBe(vinyl);
    expect(physicalModel(edition(5, ['12" Vinyl', '7" Vinyl']))).toBe("vinyl");
    expect(physicalModel(edition(6, ["Cassette"]))).toBe("cassette");
    expect(physicalModel(edition(7, ["CD", "Cassette"]))).toBeNull();
    expect(physicalModel(edition(8, ["Digital Media"]))).toBeNull();
  });
});
