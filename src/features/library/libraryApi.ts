import { readCsrfCookie } from "../auth/authApi";
import type { Album, ReleaseSummary } from "../../types/album";
import { isMusicBrainzId } from "../../utils/musicbrainzId";

export type LibrarySection = "wishlist" | "listening" | "collection" | "ratings";
export type LibraryRecord = { key: string; album: Album; date: string; detail: string; acquiredOn?: string | null; notes?: string | null; score?: number; recommendationId?: number; formats?: string[]; catalogueNumbers?: string[]; edition?: ReleaseSummary };
export type LibraryPage = { items: LibraryRecord[]; total: number; nextOffset: number | null };
export const libraryPageSize = 25;

export class LibraryError extends Error {
  constructor(public readonly status: number, message: string, public readonly code?: string, public readonly retryAfterSeconds?: number) { super(message); this.name = "LibraryError"; }
}

const invalid = () => new LibraryError(502, "Invalid library response.");
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}
function string(value: unknown): string { if (typeof value !== "string") throw invalid(); return value; }
function id(value: unknown): string { const result = string(value); if (!isMusicBrainzId(result)) throw invalid(); return result; }
function count(value: unknown): number { if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw invalid(); return value; }
function date(value: unknown): string { const result = string(value); if (!Number.isFinite(Date.parse(result))) throw invalid(); return result; }
function array(value: unknown): unknown[] { if (!Array.isArray(value)) throw invalid(); return value; }

export function libraryAlbum(value: unknown): Album {
  const album = record(value);
  const artist = array(album.artists).map((value) => {
    const credit = record(value);
    return string(credit.credited_name) + string(credit.join_phrase);
  }).join("");
  const year = typeof album.first_release_date === "string" && /^\d{4}/.test(album.first_release_date) ? Number(album.first_release_date.slice(0, 4)) : null;
  return { id: id(album.mbid), title: string(album.title), artist: artist || "Unknown artist", year, catalogue: "" };
}

export function decodeLibraryPage(value: unknown, section: LibrarySection, offset: number): LibraryPage {
  const payload = record(value);
  const meta = record(payload.meta);
  const total = count(meta.total);
  const nextOffset = meta.next_offset === null ? null : count(meta.next_offset);
  if (meta.offset !== offset || meta.limit !== libraryPageSize || (nextOffset !== null && (nextOffset <= offset || nextOffset > (section === "collection" ? 2_147_483_647 : 10_000)))) throw invalid();
  const items = array(payload.data).map((value): LibraryRecord => {
    const entry = record(value);
    if (section === "collection") {
      const release = record(entry.release);
      const formats = array(release.media).map((medium) => record(medium).format).filter((format): format is string => typeof format === "string" && !!format);
      const album = libraryAlbum(release.album);
      const catalogueNumbers = Array.isArray(release.labels) ? release.labels.map(label => record(label).catalogue_number).filter((value): value is string => typeof value === "string" && !!value) : [];
      const uniqueFormats = [...new Set(formats)];
      const edition = typeof release.mbid === "string" && isMusicBrainzId(release.mbid) ? {
        id: release.mbid.toLowerCase(), title: string(release.title),
        date: typeof release.release_date === "string" ? release.release_date : "",
        country: typeof release.country === "string" ? release.country : "",
        status: typeof release.status === "string" ? release.status : "",
        disambiguation: typeof release.disambiguation === "string" ? release.disambiguation : "",
        formats: uniqueFormats,
      } : undefined;
      return { ...(edition ? { edition } : {}), formats: uniqueFormats, catalogueNumbers: [...new Set(catalogueNumbers)], key: String(count(entry.id)), album, date: date(entry.created_at), acquiredOn: entry.acquired_on == null ? null : string(entry.acquired_on), notes: entry.notes == null ? null : string(entry.notes), detail: [string(release.title), [...new Set(formats)].join(" / ") || "Unknown format", release.country, release.release_date].filter(Boolean).join(" · ") };
    }
    const album = libraryAlbum(entry.album);
    const origin = typeof entry.recommended_by === "string" ? `Recommended by ${entry.recommended_by}` : null;
    if (section === "ratings") {
      const score = count(entry.score); if (score < 1 || score > 10) throw invalid();
      return { key: String(album.id), album, date: date(entry.updated_at), detail: `${score}/10`, score };
    }
    return section === "wishlist"
      ? { key: String(album.id), album, date: date(entry.added_at), detail: origin ?? "Saved by you", ...(entry.recommendation_id == null ? {} : { recommendationId: count(entry.recommendation_id) }) }
      : { key: String(count(entry.id)), album, date: date(entry.listened_at), detail: origin ?? "Listened" };
  });
  if (items.length > libraryPageSize) throw invalid();
  return { items, total, nextOffset };
}

export async function request(path: string, options: RequestInit = {}): Promise<Response> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  const response = await fetch(path, { ...options, headers, credentials: "same-origin", cache: "no-store", redirect: "error" });
  if (!response.ok) {
    const messages: Record<number, string> = { 401: "Session expired. Check your account and sign in again.", 409: "Your active account has changed. Check your session.", 419: "Session token expired. Check your account before trying again.", 404: "Record not found.", 422: "Invalid request.", 429: "Too many requests. Try again later.", 503: "Catalogue temporarily unavailable. Try again later." };
    const payload: unknown = await response.json().catch(() => null);
    const code = payload && typeof payload === "object" && "error" in payload && payload.error && typeof payload.error === "object" && "code" in payload.error && typeof payload.error.code === "string" ? payload.error.code : undefined;
    const retryAfter = response.headers.get("Retry-After");
    const retryAfterSeconds = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) : undefined;
    const operationMessages: Record<string, string> = {
      social_conflict: "Recommendation has already been processed.",
      idempotency_conflict: "This attempt was already used with different details. Start a new attempt.",
      idempotency_resource_removed: "The record created by this attempt was removed.",
    };
    throw new LibraryError(response.status, (code && operationMessages[code]) || messages[response.status] || "Library request failed.", code, retryAfterSeconds);
  }
  return response;
}
export async function json(response: Response): Promise<unknown> { return response.json().catch(() => { throw invalid(); }); }
function albumPath(mbid: string): string {
  if (!isMusicBrainzId(mbid)) throw new LibraryError(422, "Invalid album ID.");
  return `/api/v1/library/wishlist/${mbid.toLowerCase()}`;
}
export async function listLibrary(userId: number, section: LibrarySection, offset: number, signal?: AbortSignal, filters?: { source: string; sort: string; friend?: string; q?: string }): Promise<LibraryPage> {
  const suffix = filters ? `&${new URLSearchParams({ source: filters.source, sort: filters.sort, ...(filters.friend ? { friend: filters.friend } : {}), ...(filters.q ? { q: filters.q } : {}) }).toString()}` : "";
  return decodeLibraryPage(await json(await request(`/api/v1/library/${section}?limit=${libraryPageSize}&offset=${offset}${suffix}`, { signal, headers: { "X-Rotation-Account": String(userId) } })), section, offset);
}
export async function getSaved(userId: number, mbid: string, signal?: AbortSignal): Promise<boolean> {
  const data = record(record(await json(await request(albumPath(mbid), { signal, headers: { "X-Rotation-Account": String(userId) } }))).data);
  if (data.mbid !== mbid.toLowerCase() || typeof data.saved !== "boolean") throw invalid();
  return data.saved;
}
export async function setSaved(userId: number, mbid: string, saved: boolean): Promise<void> {
  const path = albumPath(mbid);
  const response = await privateWrite(userId, path, saved ? "PUT" : "DELETE");
  if (!saved) { if (response.status !== 204) throw invalid(); return; }
  const data = record(record(await json(response)).data);
  if (data.mbid !== mbid.toLowerCase() || data.saved !== true) throw invalid();
}

export function isSessionError(error: unknown): boolean { return error instanceof LibraryError && [401, 409, 419].includes(error.status) && !["social_conflict", "idempotency_conflict"].includes(error.code ?? ""); }

export async function privateWrite(userId: number, path: string, method: "POST" | "PUT" | "PATCH" | "DELETE", body?: unknown, signal?: AbortSignal, idempotencyKey?: string): Promise<Response> {
  const bootstrap = await request("/sanctum/csrf-cookie", { signal });
  if (bootstrap.status !== 204) throw invalid();
  const csrf = readCsrfCookie(document.cookie);
  if (!csrf) throw new LibraryError(419, "CSRF cookie unavailable. Enable cookies and try again.");
  const headers = new Headers({ "X-XSRF-TOKEN": csrf, "X-Rotation-Account": String(userId) });
  if (idempotencyKey) headers.set("Idempotency-Key", idempotencyKey);
  const multipart = typeof FormData !== "undefined" && body instanceof FormData;
  if (body !== undefined && !multipart) headers.set("Content-Type", "application/json");
  return request(path, { method, headers, body: multipart ? body : JSON.stringify(body), signal });
}
export async function privateRead(userId: number, path: string, signal?: AbortSignal): Promise<unknown> {
  return json(await request(path, { signal, headers: { "X-Rotation-Account": String(userId) } }));
}
function entityPath(section: string, mbid: string) {
  if (!isMusicBrainzId(mbid)) throw new LibraryError(422, "Invalid MusicBrainz ID.");
  return `/api/v1/library/${section}/${mbid.toLowerCase()}`;
}
function entryPath(section: string, key: string) {
  if (!/^[1-9][0-9]{0,17}$/.test(key)) throw new LibraryError(422, "Invalid record ID.");
  return `/api/v1/library/${section}/${key}`;
}
export async function getRating(userId: number, mbid: string, signal?: AbortSignal): Promise<number | null> {
  const data = record(record(await privateRead(userId, entityPath("ratings", mbid), signal)).data);
  if (data.mbid !== mbid.toLowerCase() || (data.score !== null && (typeof data.score !== "number" || !Number.isInteger(data.score) || data.score < 1 || data.score > 10))) throw invalid();
  return data.score as number | null;
}
export async function setRating(userId: number, mbid: string, score: number | null): Promise<void> {
  if (score !== null && (!Number.isInteger(score) || score < 1 || score > 10)) throw new LibraryError(422, "Invalid score.");
  const response = await privateWrite(userId, entityPath("ratings", mbid), score === null ? "DELETE" : "PUT", score === null ? undefined : { score });
  if (response.status !== (score === null ? 204 : 200)) throw invalid();
}
export async function logListen(userId: number, mbid: string, key?: string): Promise<void> {
  const response = await privateWrite(userId, entityPath("listening", mbid), "POST", {}, undefined, key);
  if (response.status !== 201) throw invalid();
}
export async function deleteListen(userId: number, key: string): Promise<void> {
  if ((await privateWrite(userId, entryPath("listening", key), "DELETE")).status !== 204) throw invalid();
}
export type CopyMetadata = { acquired_on: string | null; notes: string | null };
export async function addCopy(userId: number, mbid: string, metadata: CopyMetadata, key?: string): Promise<void> {
  if ((await privateWrite(userId, entityPath("collection/releases", mbid), "POST", metadata, undefined, key)).status !== 201) throw invalid();
}
export async function editCopy(userId: number, key: string, metadata: Partial<CopyMetadata>): Promise<void> {
  if ((await privateWrite(userId, entryPath("collection", key), "PATCH", metadata)).status !== 200) throw invalid();
}
export async function deleteCopy(userId: number, key: string): Promise<void> {
  if ((await privateWrite(userId, entryPath("collection", key), "DELETE")).status !== 204) throw invalid();
}
