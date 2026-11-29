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

export type AlbumId = number | string;

export type Album = {
  id: AlbumId;
  title: string;
  artist: string;
  year: number | null;
  catalogue: string;
  artwork?: ArtworkVariant;
};

export type Track = {
  number: number;
  title: string;
  duration?: string;
};

export type AlbumDetails = {
  type: string;
  genres: string[];
  tracks?: Track[];
  relatedAlbumIds: AlbumId[];
};
