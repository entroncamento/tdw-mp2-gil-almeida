import { privateRead, privateWrite, libraryAlbum } from "../library/libraryApi";
import type { Album } from "../../types/album";
import type { Page } from "./archiveApi";
import type { Scrobble } from "./studioPresentation";

const ROOT = "/api/v1/archive/studio";
export const studioKey = (user: number, ...parts: unknown[]) => ["library", user, "archive", "studio", ...parts];
export type Count = { label: string; count: number | string; mbid?: string };
export type PassportFields = { acquired_on: string | null; notes: string | null; condition: string | null; spine_colour: string | null; purchase_cents: number | null; purchase_currency: string | null; purchase_source: string | null };
export type Passport = PassportFields & { id: number; title: string; album_mbid: string; edition_mbid: string; edition_title: string; release_date: string | null; country: string | null; barcode: string | null };
export type PassportDetail = { copy: Passport; history: { id: number; date: string; changes: Record<string, { before: unknown; after: unknown }> }[] };
export type Session = { id: number; title: string; notes: string | null; completed_at: string | null; created_at: string; records: { title: string; mbid: string }[] };
export type Challenge = { id: number; title: string; metric: "albums" | "artists" | "decades" | "scrobbles"; target: number; starts_on: string; ends_on: string; progress: number };
export type MapData = { total: number; artists: Count[]; genres: Count[]; decades: Count[]; related: Count[]; records: Album[] };
export type ScrobbleStats = { count: number; artists: Count[]; tracks: Count[]; albums: Count[]; trend?: Count[] };
export type Yearbook = { year: number; listens: number; unique_albums: number; months: { month: number; listens: number; scrobbles: number }[]; albums: Count[]; artists: Count[]; genres: Count[]; decades: Count[]; imported: ScrobbleStats };
function data<T>(value: unknown): T {
  if (!value || typeof value !== "object" || !("data" in value) || value.data == null) throw new Error("Invalid studio response.");
  return value.data as T;
}
function path(route: string, query: Record<string, string | number> = {}) {
  const params = new URLSearchParams(Object.entries(query).filter(([,v]) => v !== "").map(([k,v]) => [k, String(v)]));
  return ROOT + route + (params.size ? `?${params}` : "");
}
export async function studioRead<T>(user: number, route: string, query: Record<string, string | number> = {}, signal?: AbortSignal): Promise<T> {
  return data<T>(await privateRead(user, path(route, query), signal));
}
export async function studioWrite<T>(user: number, route: string, method: "POST" | "PUT" | "PATCH" | "DELETE", body?: unknown, signal?: AbortSignal): Promise<T> {
  return data<T>(await (await privateWrite(user, path(route), method, body, signal)).json());
}
export async function studioRecords(user: number, q: string, offset: number, signal?: AbortSignal): Promise<Page<Album>> {
  const page = await studioRead<Page<unknown>>(user, "/records", { q, offset }, signal);
  return { ...page, items: page.items.map(libraryAlbum) };
}
export async function studioMaps(user: number, filters: Record<string, string>, signal?: AbortSignal): Promise<MapData> {
  const result = await studioRead<Omit<MapData, "records"> & { records: unknown[] }>(user, "/maps", filters, signal);
  return { ...result, records: result.records.map(libraryAlbum) };
}
export const importScrobbles = (user: number, records: Scrobble[], signal?: AbortSignal) => studioWrite<{ imported: number; skipped: number }>(user, "/scrobbles", "POST", { records }, signal);

export type LastFmImport = {
  id: number;
  name: string;
  status: "queued" | "processing" | "completed" | "failed";
  size: number;
  position: number;
  imported: number;
  skipped: number;
  rejected: number;
  finished_at: string | null;
  error: string | null;
};
export const lastFmImportKey = (user: number) => ["lastfm-import", user];
export const readLastFmImport = (user: number, signal?: AbortSignal) =>
  studioRead<{ job: LastFmImport | null }>(user, "/lastfm-import", {}, signal);
export function uploadLastFmImport(user: number, file: File, signal?: AbortSignal) {
  const form = new FormData();
  form.set("csv", file);
  return studioWrite<{ job: LastFmImport }>(user, "/lastfm-import", "POST", form, signal);
}
