import type { ReleaseSummary } from "../../types/album";
import { EDITION_ARTWORK_CONCURRENCY, editionTextureScans, type EditionArtwork } from "../catalogue/services/editionArtwork";

type EditionPage = { items: ReleaseSummary[]; nextOffset: number | null };

export type PhysicalModel = "cd" | "vinyl" | "cassette";

export function physicalModel(edition: ReleaseSummary): PhysicalModel | null {
  const formats = edition.formats.map(format => format.trim().toLowerCase());
  if (!formats.length) return null;
  if (formats.length === 1 && formats[0] === "cd") return "cd";
  if (formats.every(format => /^(?:[0-9]+"\s*)?vinyl$/.test(format))) return "vinyl";
  if (formats.every(format => /^cassette(?: tape)?$/.test(format))) return "cassette";
  return null;
}

export function supportsPhysicalModel(edition: ReleaseSummary) {
  return physicalModel(edition) !== null;
}

export function resolvePhysicalEdition(manual: ReleaseSummary | null, ranked: ReleaseSummary | null, fallback: ReleaseSummary | null) {
  const edition = manual ?? ranked ?? fallback;
  return edition && supportsPhysicalModel(edition) ? edition : null;
}

export async function findPhysicalEdition(
  loadPage: (offset: number) => Promise<EditionPage>,
  loadArtwork: (id: string) => Promise<EditionArtwork>,
  signal: AbortSignal,
): Promise<ReleaseSummary | null> {
  let winner: ReleaseSummary | null = null;
  let bestCount = 0;
  let bestCoverage = 0;
  let offset = 0;
  const seen = new Set<string>();

  while (true) {
    signal.throwIfAborted();
    const page = await loadPage(offset).catch(() => null);
    signal.throwIfAborted();
    if (!page) break;

    const candidates = page.items.filter(edition => {
      if (physicalModel(edition) !== "cd" || seen.has(edition.id)) return false;
      seen.add(edition.id);
      return true;
    });
    for (let start = 0; start < candidates.length; start += EDITION_ARTWORK_CONCURRENCY) {
      signal.throwIfAborted();
      const batch = candidates.slice(start, start + EDITION_ARTWORK_CONCURRENCY);
      // Promise.all retains catalogue order even when manifests finish out of order.
      const results = await Promise.all(batch.map(edition => loadArtwork(edition.id).catch(() => undefined)));
      signal.throwIfAborted();
      results.forEach((art, index) => {
        if (!art?.scans.length) return;
        const coverage = Object.values(editionTextureScans(art)).filter(Boolean).length;
        if (art.scans.length > bestCount || (art.scans.length === bestCount && coverage > bestCoverage)) {
          winner = batch[index];
          bestCount = art.scans.length;
          bestCoverage = coverage;
        }
      });
    }
    if (page.nextOffset === null || page.nextOffset <= offset) break;
    offset = page.nextOffset;
  }

  return winner;
}
