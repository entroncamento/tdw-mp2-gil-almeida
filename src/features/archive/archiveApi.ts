import { libraryAlbum, privateRead, privateWrite } from "../library/libraryApi";
import type { Album } from "../../types/album";

export type Page<T> = { items: T[]; total: number; next_offset: number | null };
export type Listen = { id: number; album: Album; date: string; notes?: string | null; friend?: string };
export type Diary = { month: string; days: { day: string; count: number }[]; listens: number; unique_albums: number; records: Page<Listen> };
export type Edition = { mbid: string; title: string; date: string | null; country: string | null; formats: string[] };
export type Copy = { id: number; album: Album; edition: Edition; condition: string | null; colour: string | null };
export type SavedEdition = { album: Album; edition: Edition; saved: boolean };
export type Count = { label: string | number; count: number | string; mbid?: string };
export type Collection = { copies: number; unique_editions: number; genres: Count[]; decades: Count[]; conditions: Count[]; records: Page<Copy> };
export type DNA = { listens: number; albums: number; rated: number; average_rating: string | number | null; artists: Count[]; genres: Count[]; decades: Count[]; trend: (Count & { top_artist: string | null; top_genre: string | null })[]; scores: Count[]; genre_covered_listens: number };

const ROOT = "/api/v1/archive";
function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid archive response.");
  return value as Record<string, unknown>;
}
function list<T>(value: unknown, decode: (row: unknown) => T): T[] {
  if (!Array.isArray(value)) throw new Error("Invalid archive list.");
  return value.map(decode);
}
function page<T>(value: unknown, decode: (row: unknown) => T): Page<T> {
  const row = obj(value);
  if (typeof row.total !== "number" || !Number.isSafeInteger(row.total) || row.total < 0 || (row.next_offset !== null && (typeof row.next_offset !== "number" || !Number.isSafeInteger(row.next_offset) || row.next_offset < 1))) throw new Error("Invalid archive pagination.");
  const items = list(row.items, decode);
  if (items.length > 24) throw new Error("Invalid archive page size.");
  return { items, total: row.total, next_offset: row.next_offset };
}
function albumRow<T extends { album: Album }>(value: unknown): T {
  const row = obj(value);
  return { ...row, album: libraryAlbum(row.album) } as T;
}
function raw<T>(value: unknown): T { return obj(value) as T; }
async function read(user: number, path: string, signal?: AbortSignal): Promise<unknown> {
  return obj(await privateRead(user, ROOT + path, signal)).data;
}
export function queryString(params: Record<string, string | number>): string {
  return "?" + new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
}
export async function getDiary(user: number, month: string, day: string, offset: number, signal?: AbortSignal): Promise<Diary> {
  const data = raw<Diary>(await read(user, "/diary" + queryString({ month, ...(day ? { day } : {}), offset }), signal));
  return { ...data, records: page(data.records, albumRow<Listen>) };
}
export async function getCollection(user: number, order: string, { genre, decade, condition }: { genre: string; decade: string; condition: string }, offset: number, signal?: AbortSignal): Promise<Collection> {
  const data = raw<Collection>(await read(user, "/collection" + queryString({ order, ...(genre ? { genre } : {}), ...(decade ? { decade } : {}), ...(condition ? { condition } : {}), offset }), signal));
  return { ...data, records: page(data.records, albumRow<Copy>) };
}
export async function getEditions(user: number, q: string, saved: boolean, offset: number, signal?: AbortSignal, edition = "") {
  return page(await read(user, "/editions" + queryString({ q, saved: saved ? 1 : 0, offset, ...(edition ? { edition } : {}) }), signal), albumRow<SavedEdition>);
}
export async function getDNA(user: number, signal?: AbortSignal): Promise<DNA> { return raw<DNA>(await read(user, "/dna", signal)); }
export const saveNote = (user: number, event: number, notes: string) => privateWrite(user, `${ROOT}/diary/${event}`, "PATCH", { notes: notes || null });
export const saveCopy = (user: number, id: number, condition: string, colour: string) => privateWrite(user, `${ROOT}/collection/${id}`, "PATCH", { condition: condition || null, colour: colour || null });
export const toggleEdition = (user: number, mbid: string, saved: boolean) => privateWrite(user, `${ROOT}/editions/${encodeURIComponent(mbid)}`, saved ? "PUT" : "DELETE");

export async function getRatedAlbums(user: number, kind: "genre" | "decade", value: string, offset: number, year?: number, signal?: AbortSignal) {
  return page(await read(user, "/rated-albums" + queryString({ kind, value, offset, ...(year === undefined ? {} : { year }) }), signal), albumRow<{ album: Album; score: number | null; listens: number }>);
}
