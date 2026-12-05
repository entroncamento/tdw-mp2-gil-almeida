export type Scrobble = { artist: string; track: string; album: string | null; uts: number };
// Quoted CSV fields, escaped quotes, CRLF and embedded line breaks.
function* csvRows(text: string): Generator<string[]> {
  let row: string[] = []; let value = ""; let quoted = false; let closed = false;
  const push = () => { row.push(value); value = ""; closed = false; };
  const end = () => { push(); const completed = row; row = []; return completed; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i+1] === '"') { value += '"'; i++; } else { quoted = false; closed = true; } } else value += c; continue; }
    if (c === ",") { push(); continue; }
    if (c === "\n" || c === "\r") { if (c === "\r" && text[i+1] === "\n") i++; const completed = end(); if (completed.some(cell => cell.trim())) yield completed; continue; }
    if (closed) throw new Error("Invalid quoted CSV field.");
    if (c === '"') { if (value) throw new Error("Invalid CSV quote."); quoted = true; } else value += c;
  }
  if (quoted) throw new Error("Unclosed CSV quote.");
  const completed = end(); if (completed.some(cell => cell.trim())) yield completed;
}
export function* csvScrobbles(text: string): Generator<Scrobble | null> {
  const rows = csvRows(text.replace(/^\uFEFF/, ""));
  const header = rows.next().value;
  if (!header) throw new Error("Missing CSV header.");
  const keys = (header as string[]).map(cell => cell.trim().toLowerCase());
  const artist = keys.indexOf("artist"), track = keys.indexOf("track"), album = keys.indexOf("album");
  const date = ["timestamp", "uts", "date", "played_at"].map(key => keys.indexOf(key)).find(index => index >= 0) ?? -1;
  if (artist < 0 || track < 0 || date < 0) throw new Error("CSV must have artist, track and uts/timestamp/date/played_at headers; album is optional.");
  for (const row of rows) {
    if (row.length !== keys.length) { yield null; continue; }
    const value = row[date].trim();
    // Never infer a local timezone or fabricate an unknown time.
    const uts = /^\d+$/.test(value) ? Number(value) : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? Math.floor(Date.parse(value) / 1000) : NaN;
    yield normalizeScrobble({ artist: row[artist], track: row[track], album: album < 0 ? null : row[album], uts });
  }
}
export function parseScrobbles(text: string): Scrobble[] {
  const clean = text.replace(/^\uFEFF/, "").trim();
  if (!clean) throw new Error("The file is empty.");
  const raw: unknown = clean.startsWith("[") ? JSON.parse(clean) : !clean.startsWith("{") ? [...csvScrobbles(clean)] : clean.split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line));
  if (!Array.isArray(raw) || !raw.length) throw new Error("Expected at least one scrobble.");
  return raw.map((entry: unknown, index) => {
    const row = normalizeScrobble(entry);
    if (!row) throw new Error(`Invalid artist, track or timestamp in scrobble ${index + 1}.`);
    return row;
  });
}

function normalizeScrobble(entry: unknown): Scrobble | null {
  if (!entry || typeof entry !== "object") return null;
  const r = entry as Record<string, unknown>;
  if (typeof r.artist !== "string" || typeof r.track !== "string" || (r.album != null && typeof r.album !== "string")) return null;
  const artist = r.artist.trim(), track = r.track.trim(), album = typeof r.album === "string" ? r.album.trim() || null : null;
  if (!artist || !track || [artist, track, album ?? ""].some(text => [...text].length > 512 || text.includes("\0"))
      || typeof r.uts !== "number" || !Number.isSafeInteger(r.uts) || r.uts <= 0 || r.uts > Math.floor(Date.now() / 1000) + 300) return null;
  return { artist, track, album, uts: r.uts };
}
export function priceToCents(value: string): number | null {
  const text = value.trim().replace(",", ".");
  if (!text) return null;
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(text)) throw new Error("Use a non-negative price with at most two decimals.");
  const [whole, fraction = ""] = text.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (cents > 100000000) throw new Error("Price exceeds the allowed maximum.");
  return cents;
}
export function batches<T>(rows: T[], size = 200): T[][] {
  if (!Number.isInteger(size) || size < 1) throw new Error("Invalid batch size.");
  const result: T[][] = [];
  for (let i = 0; i < rows.length; i += size) result.push(rows.slice(i, i + size));
  return result;
}
