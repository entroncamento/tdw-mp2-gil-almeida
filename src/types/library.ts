import type { AlbumId } from "./album";

export type LibraryView = "To Listen" | "Listened" | "Collection";
export type LibrarySource = "self" | "friend";
export type LibrarySourceFilter = "all" | LibrarySource;

// A recommendation must identify its sender.
type EntrySource =
  | { source: "self"; recommendedBy?: never }
  | { source: "friend"; recommendedBy: string };

type EntryState =
  | { view: "To Listen"; status: "Queued" }
  | { view: "Listened"; status: "Listened" }
  | { view: "Collection"; status: "Vinyl" | "CD" | "Cassette" };

export type LibraryEntry = {
  id: number;
  albumId: AlbumId;
  dateAdded: string;
} & EntrySource & EntryState;

export function isLibrarySourceFilter(value: string): value is LibrarySourceFilter {
  return value === "all" || value === "self" || value === "friend";
}
