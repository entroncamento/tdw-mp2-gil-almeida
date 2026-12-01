import { readCsrfCookie } from "../auth/authApi";
import type { Album } from "../../types/album";
import { isMusicBrainzId } from "../../utils/musicbrainzId";

export type LibrarySection = "wishlist" | "listening" | "collection";
export type LibraryRecord = { key: string; album: Album; date: string; detail: string };
export type LibraryPage = { items: LibraryRecord[]; total: number; nextOffset: number | null };
export const libraryPageSize = 25;

export class LibraryError extends Error {
  constructor(public readonly status: number, message: string) { super(message); this.name = "LibraryError"; }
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
  if (meta.offset !== offset || meta.limit !== libraryPageSize || (nextOffset !== null && (nextOffset <= offset || nextOffset > 10000))) throw invalid();
  const items = array(payload.data).map((value): LibraryRecord => {
    const entry = record(value);
    if (section === "collection") {
      const release = record(entry.release);
      const formats = array(release.media).map((medium) => record(medium).format).filter((format): format is string => typeof format === "string" && !!format);
      const album = libraryAlbum(release.album);
      return { key: String(count(entry.id)), album, date: date(entry.created_at), detail: [string(release.title), [...new Set(formats)].join(" / ") || "Unknown format", release.country, release.release_date].filter(Boolean).join(" · ") };
    }
    const album = libraryAlbum(entry.album);
    return section === "wishlist"
      ? { key: String(album.id), album, date: date(entry.added_at), detail: "Saved by you" }
      : { key: String(count(entry.id)), album, date: date(entry.listened_at), detail: "Listened" };
  });
  if (items.length > libraryPageSize) throw invalid();
  return { items, total, nextOffset };
}

async function request(path: string, options: RequestInit = {}): Promise<Response> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  const response = await fetch(path, { ...options, headers, credentials: "same-origin", cache: "no-store", redirect: "error" });
  if (!response.ok) {
    const messages: Record<number, string> = { 401: "Session expired. Check your account and sign in again.", 409: "Your active account has changed. Check your session.", 419: "Session token expired. Check your account before trying again.", 404: "Record not found.", 422: "Invalid request.", 429: "Too many requests. Try again later.", 503: "Catalogue temporarily unavailable. Try again later." };
    throw new LibraryError(response.status, messages[response.status] ?? "Library request failed.");
  }
  return response;
}
async function json(response: Response): Promise<unknown> { return response.json().catch(() => { throw invalid(); }); }
function albumPath(mbid: string): string {
  if (!isMusicBrainzId(mbid)) throw new LibraryError(422, "Invalid album ID.");
  return `/api/v1/library/wishlist/${mbid.toLowerCase()}`;
}
export async function listLibrary(userId: number, section: LibrarySection, offset: number, signal?: AbortSignal): Promise<LibraryPage> {
  return decodeLibraryPage(await json(await request(`/api/v1/library/${section}?limit=${libraryPageSize}&offset=${offset}`, { signal, headers: { "X-Rotation-Account": String(userId) } })), section, offset);
}
export async function getSaved(userId: number, mbid: string, signal?: AbortSignal): Promise<boolean> {
  const data = record(record(await json(await request(albumPath(mbid), { signal, headers: { "X-Rotation-Account": String(userId) } }))).data);
  if (data.mbid !== mbid.toLowerCase() || typeof data.saved !== "boolean") throw invalid();
  return data.saved;
}
export async function setSaved(userId: number, mbid: string, saved: boolean): Promise<void> {
  const path = albumPath(mbid);
  const bootstrap = await request("/sanctum/csrf-cookie");
  if (bootstrap.status !== 204) throw invalid();
  const csrf = readCsrfCookie(document.cookie);
  if (!csrf) throw new LibraryError(419, "CSRF cookie unavailable. Enable cookies and try again.");
  const response = await request(path, { method: saved ? "PUT" : "DELETE", headers: { "X-XSRF-TOKEN": csrf, "X-Rotation-Account": String(userId) } });
  if (!saved) { if (response.status !== 204) throw invalid(); return; }
  const data = record(record(await json(response)).data);
  if (data.mbid !== mbid.toLowerCase() || data.saved !== true) throw invalid();
}

export function isSessionError(error: unknown): boolean { return error instanceof LibraryError && [401, 409, 419].includes(error.status); }
