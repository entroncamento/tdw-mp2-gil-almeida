export type LibraryView = "To Listen" | "Listened" | "Collection";
export type LibrarySource = "self" | "friend";

export type LibraryEntry = {
  id: number;
  albumId: number;
  view: LibraryView;
  dateAdded: string;
  status: string;
  source: LibrarySource;
  recommendedBy?: string;
};

export const libraryEntries: LibraryEntry[] = [
  {
    id: 1,
    albumId: 1,
    view: "To Listen",
    dateAdded: "2025-05-22",
    status: "Queued",
    source: "self",
  },
  {
    id: 2,
    albumId: 7,
    view: "To Listen",
    dateAdded: "2025-05-20",
    status: "Queued",
    source: "friend",
    recommendedBy: "Mina K.",
  },
  {
    id: 3,
    albumId: 3,
    view: "To Listen",
    dateAdded: "2025-05-17",
    status: "Queued",
    source: "friend",
    recommendedBy: "Jon Bell",
  },
  {
    id: 4,
    albumId: 11,
    view: "To Listen",
    dateAdded: "2025-05-11",
    status: "Queued",
    source: "self",
  },
  {
    id: 5,
    albumId: 8,
    view: "To Listen",
    dateAdded: "2025-05-04",
    status: "Queued",
    source: "friend",
    recommendedBy: "Leah S.",
  },
  {
    id: 6,
    albumId: 5,
    view: "To Listen",
    dateAdded: "2025-04-28",
    status: "Queued",
    source: "self",
  },
  {
    id: 7,
    albumId: 6,
    view: "To Listen",
    dateAdded: "2025-04-19",
    status: "Queued",
    source: "self",
  },
  {
    id: 8,
    albumId: 10,
    view: "To Listen",
    dateAdded: "2025-04-08",
    status: "Queued",
    source: "friend",
    recommendedBy: "Mina K.",
  },
  {
    id: 9,
    albumId: 4,
    view: "Listened",
    dateAdded: "2025-05-18",
    status: "Listened",
    source: "self",
  },
  {
    id: 10,
    albumId: 2,
    view: "Listened",
    dateAdded: "2025-05-02",
    status: "Listened",
    source: "self",
  },
  {
    id: 11,
    albumId: 9,
    view: "Listened",
    dateAdded: "2025-04-14",
    status: "Listened",
    source: "friend",
    recommendedBy: "Theo R.",
  },
  {
    id: 12,
    albumId: 6,
    view: "Listened",
    dateAdded: "2025-03-27",
    status: "Listened",
    source: "self",
  },
  {
    id: 13,
    albumId: 1,
    view: "Collection",
    dateAdded: "2025-05-09",
    status: "Vinyl",
    source: "self",
  },
  {
    id: 14,
    albumId: 5,
    view: "Collection",
    dateAdded: "2025-02-21",
    status: "Vinyl",
    source: "self",
  },
  {
    id: 15,
    albumId: 11,
    view: "Collection",
    dateAdded: "2024-11-08",
    status: "CD",
    source: "self",
  },
];
