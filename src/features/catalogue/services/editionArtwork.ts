import { isMusicBrainzId } from "../../../utils/musicbrainzId";
export type EditionScan = { id: string; types: string[]; front: boolean; back: boolean; comment: string; url: string; preview: string };
export type EditionArtwork = { scans: EditionScan[]; front?: EditionScan; back?: EditionScan; disc?: EditionScan; booklet: EditionScan[]; spine: EditionScan[]; tray: EditionScan[] };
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
  const seen = new Set<string>();
  for (const raw of body.images) {
    const row = object(raw);
    if (!row || row.approved !== true) continue;
    const id = typeof row.id === 'number' && Number.isSafeInteger(row.id) ? String(row.id) : typeof row.id === 'string' ? row.id : '';
    const url = artworkUrl(row.image);
    if (!id || !url || seen.has(id)) continue;
    const thumbnails = object(row.thumbnails);
    const preview = artworkUrl(thumbnails?.['500']) ?? artworkUrl(thumbnails?.['small']) ?? artworkUrl(thumbnails?.['250']) ?? artworkUrl(thumbnails?.['1200']) ?? url;
    const types = Array.isArray(row.types) ? row.types.filter((value): value is string => typeof value === 'string') : [];
    scans.push({ id, types, front: row.front === true, back: row.back === true, comment: typeof row.comment === 'string' ? row.comment : '', url, preview });
    seen.add(id);
  }
  return { scans, front: scans.find(scan => scan.front) ?? scans.find(scan => scan.types.includes('Front')), back: scans.find(scan => scan.back) ?? scans.find(scan => scan.types.includes('Back')), disc: scans.find(scan => scan.types.includes('Medium')), booklet: scans.filter(scan => scan.types.includes('Booklet')), spine: scans.filter(scan => scan.types.includes('Spine')), tray: scans.filter(scan => scan.types.includes('Tray')) };
}
export async function fetchEditionArtwork(id: string, signal?: AbortSignal): Promise<EditionArtwork> {
  if (!isMusicBrainzId(id)) throw new Error('Invalid edition identifier.');
  const response = await fetch(`https://coverartarchive.org/release/${id.toLowerCase()}`, { signal, credentials: 'omit', headers: { Accept: 'application/json' } });
  if (response.status === 404) return parseEditionArtwork({ images: [] });
  if (!response.ok) throw new Error(`Cover Art Archive unavailable (HTTP ${response.status}).`);
  return parseEditionArtwork(await response.json());
}
