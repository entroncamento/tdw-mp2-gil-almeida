import { queryOptions } from "@tanstack/react-query";
import { isMusicBrainzId } from "../../../utils/musicbrainzId";
export type EditionScan = { id: string; types: string[]; front: boolean; back: boolean; comment: string; url: string; preview: string };
export type EditionArtwork = { scans: EditionScan[]; front?: EditionScan; back?: EditionScan; disc?: EditionScan; booklet: EditionScan[]; spine: EditionScan[]; tray: EditionScan[] };

export const EDITION_ARTWORK_CONCURRENCY = 3;
let activeRequests = 0;
const waiting: Array<() => void> = [];

export function editionTextureScans(art: EditionArtwork | undefined) {
  return {
    front: art?.front,
    back: art?.back,
    disc: art?.disc,
    inside: art?.booklet.find(scan => !scan.front && !scan.types.includes("Front")),
    tray: art?.tray[0],
  };
}

export function editionArtworkQuery(id: string) {
  return queryOptions({
    queryKey: ["edition-artwork", id.toLowerCase()],
    queryFn: ({ signal }) => fetchEditionArtwork(id, signal),
    staleTime: 30 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
  });
}
function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function artworkUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return undefined;
    if (url.hostname !== 'coverartarchive.org' && url.hostname !== 'archive.org' && !url.hostname.endsWith('.archive.org')) return undefined;
    url.protocol = 'https:';
    return url.href;
  } catch { return undefined; }
}
export function parseEditionArtwork(payload: unknown): EditionArtwork {
  const body = object(payload);
  if (!Array.isArray(body?.images)) throw new Error("Invalid artwork manifest.");
  const scans: EditionScan[] = [];
  const byId = new Map<string, EditionScan>();
  const byUrl = new Map<string, EditionScan>();
  for (const raw of body.images) {
    const row = object(raw);
    if (!row || row.approved !== true) continue;
    const id = typeof row.id === 'number' && Number.isSafeInteger(row.id) ? String(row.id) : typeof row.id === 'string' ? row.id : '';
    const url = artworkUrl(row.image);
    if (!id || !url) continue;
    const thumbnails = object(row.thumbnails);
    const preview = artworkUrl(thumbnails?.['500']) ?? artworkUrl(thumbnails?.['small']) ?? artworkUrl(thumbnails?.['250']) ?? artworkUrl(thumbnails?.['1200']) ?? url;
    const types = Array.isArray(row.types) ? row.types.filter((value): value is string => typeof value === 'string') : [];
    const scan = byId.get(id) ?? byUrl.get(url);
    if (scan) {
      scan.types = [...new Set([...scan.types, ...types])];
      scan.front ||= row.front === true;
      scan.back ||= row.back === true;
      byId.set(id, scan);
      byUrl.set(url, scan);
    } else {
      const image = { id, types, front: row.front === true, back: row.back === true, comment: typeof row.comment === 'string' ? row.comment : '', url, preview };
      scans.push(image);
      byId.set(id, image);
      byUrl.set(url, image);
    }
  }
  return { scans, front: scans.find(scan => scan.front) ?? scans.find(scan => scan.types.includes('Front')), back: scans.find(scan => scan.back) ?? scans.find(scan => scan.types.includes('Back')), disc: scans.find(scan => scan.types.includes('Medium')), booklet: scans.filter(scan => scan.types.includes('Booklet')), spine: scans.filter(scan => scan.types.includes('Spine')), tray: scans.filter(scan => scan.types.includes('Tray')) };
}
export async function fetchEditionArtwork(id: string, signal?: AbortSignal): Promise<EditionArtwork> {
  if (!isMusicBrainzId(id)) throw new Error('Invalid edition identifier.');
  signal?.throwIfAborted();
  if (activeRequests < EDITION_ARTWORK_CONCURRENCY) activeRequests++;
  else await new Promise<void>(resolve => waiting.push(resolve));
  try {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(10_000);
    const response = await fetch(`https://coverartarchive.org/release/${id.toLowerCase()}`, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      credentials: 'omit',
      headers: { Accept: 'application/json' },
    });
    if (response.status === 404) return parseEditionArtwork({ images: [] });
    if (!response.ok) throw new Error(`Cover Art Archive unavailable (HTTP ${response.status}).`);
    return parseEditionArtwork(await response.json());
  } finally {
    const next = waiting.shift();
    if (next) next();
    else activeRequests--;
  }
}
