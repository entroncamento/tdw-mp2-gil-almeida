export const exploreSortOptions = [
  { value: "recent", label: "MusicBrainz order" },
  { value: "release-year", label: "Release year (this page)" },
  { value: "artist", label: "Artist A–Z (this page)" },
] as const;

export type ExploreSort = (typeof exploreSortOptions)[number]["value"];

export const librarySortOptions = [
  { value: "newest", label: "Newest added" },
  { value: "oldest", label: "Oldest added" },
  { value: "album", label: "Album A–Z" },
] as const;

export type LibrarySort = (typeof librarySortOptions)[number]["value"];

export function isExploreSort(value: string): value is ExploreSort {
  return exploreSortOptions.some((option) => option.value === value);
}

export function isLibrarySort(value: string): value is LibrarySort {
  return librarySortOptions.some((option) => option.value === value);
}

export type AlbumScope = "main" | "all";
