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
  discoveryCover?: string | null;
  artwork?: ArtworkVariant;
};

export type Track = {
  number: number;
  title: string;
  duration?: string;
  durationMs?: number;
  positionLabel?: string;
};

export type AlbumDetails = {
  type: string;
  genres: string[];
  artistCredits?: { id?: string; name: string; joinPhrase: string }[];
  tracks?: Track[];
  relatedAlbumIds: AlbumId[];
};

export type ReleaseSummary = {
  id: string;
  title: string;
  date: string;
  country: string;
  status: string;
  formats: string[];
  disambiguation: string;
};

export type ReleaseMedium = {
  position: number;
  title: string;
  format: string;
  tracks: Track[];
};

export type ReleaseDetail = ReleaseSummary & {
  albumId?: string;
  media: ReleaseMedium[];
  labels: string[];
  catalogueNumbers: string[];
};
