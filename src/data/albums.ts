export type ArtworkVariant =
  | "orbit"
  | "field"
  | "blueprint"
  | "blocks"
  | "sun"
  | "type"
  | "portrait"
  | "waves"
  | "green"
  | "paper";

export type Album = {
  id: number;
  title: string;
  artist: string;
  year: number;
  catalogue: string;
  artwork?: ArtworkVariant;
};

export type Track = {
  number: number;
  title: string;
  duration?: string;
};

export type AlbumDetails = {
  albumId: number;
  type: string;
  genres: string[];
  tracks?: Track[];
  relatedAlbumIds: number[];
};

export const albums: Album[] = [
  {
    id: 1,
    title: "Patterns of Departure",
    artist: "Nala Sinephro",
    year: 2024,
    catalogue: "0081",
    artwork: "orbit",
  },
  {
    id: 2,
    title: "Memory Lake",
    artist: "Marta Salogni",
    year: 2023,
    catalogue: "0214",
    artwork: "field",
  },
  {
    id: 3,
    title: "Horizons, Repeated",
    artist: "Carlos Niño & Friends",
    year: 2024,
    catalogue: "0347",
    artwork: "blueprint",
  },
  {
    id: 4,
    title: "Soft Focus",
    artist: "Ela Minus",
    year: 2022,
    catalogue: "0188",
    artwork: "blocks",
  },
  {
    id: 5,
    title: "All the Places We Have Been",
    artist: "The Vernon Spring",
    year: 2021,
    catalogue: "0056",
    artwork: "sun",
  },
  {
    id: 6,
    title: "No Fixed Point",
    artist: "Klein",
    year: 2024,
    catalogue: "0402",
    artwork: "type",
  },
  {
    id: 7,
    title: "Sentir que no sabes",
    artist: "Mabe Fratti",
    year: 2024,
    catalogue: "0371",
    artwork: "portrait",
  },
  {
    id: 8,
    title: "Seven Waves",
    artist: "Marine Eyes",
    year: 2023,
    catalogue: "0299",
    artwork: "waves",
  },
  {
    id: 9,
    title: "Night Bloom",
    artist: "Arooj Aftab",
    year: 2024,
    catalogue: "0417",
    artwork: "green",
  },
  {
    id: 10,
    title: "Tender Forms",
    artist: "Duval Timothy",
    year: 2022,
    catalogue: "0126",
    artwork: "paper",
  },
  {
    id: 11,
    title: "Untitled Sessions: Volume III",
    artist: "Unknown Artist",
    year: 1998,
    catalogue: "0003",
  },
];

export const albumDetails: Record<number, AlbumDetails> = {
  1: {
    albumId: 1,
    type: "Studio album",
    genres: ["Ambient jazz", "Spiritual jazz", "Electronic"],
    tracks: [
      { number: 1, title: "First Light Through Glass", duration: "04:12" },
      { number: 2, title: "Aerial Lines", duration: "06:48" },
      { number: 3, title: "Patterns of Departure", duration: "08:03" },
      { number: 4, title: "Inward Current", duration: "05:27" },
      { number: 5, title: "North of the Estuary" },
      { number: 6, title: "A Quiet Return", duration: "07:16" },
    ],
    relatedAlbumIds: [2, 3, 9],
  },
  2: {
    albumId: 2,
    type: "Studio album",
    genres: ["Ambient", "Electroacoustic"],
    tracks: [
      { number: 1, title: "Shore", duration: "05:44" },
      { number: 2, title: "Memory Lake", duration: "11:08" },
      { number: 3, title: "Mineral", duration: "06:31" },
    ],
    relatedAlbumIds: [1, 8, 10],
  },
  11: {
    albumId: 11,
    type: "Archival release",
    genres: [],
    relatedAlbumIds: [6, 8],
  },
};
