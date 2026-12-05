import { LibraryError, privateRead } from "../../library/libraryApi";
import { isMusicBrainzId } from "../../../utils/musicbrainzId";

export const artistHistoryPeriods = { all: "All time", "30d": "Last 30 days", "90d": "Last 90 days", "365d": "Last 365 days" } as const;
export type ArtistHistoryPeriod = keyof typeof artistHistoryPeriods;
type Rank = { mbid: string | null; title: string; count: number };
type Interval = { date: string; count: number };
export type ArtistHistory = {
  artist_name: string | null;
  listens: number;
  albums: number;
  album_rows: Rank[];
  album_trend: Interval[];
  track_listening: { plays: number; matched_plays: number; tracks: number; albums: number; album_rows: Rank[]; track_rows: Rank[]; trend: Interval[] };
  bucket: "day" | "month";
  from: string | null;
  through: string;
};

const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const date = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value));
const ranks = (rows: Rank[]) => Array.isArray(rows) && rows.every(row => row && typeof row.title === "string" && count(row.count) && (row.mbid === null || (typeof row.mbid === "string" && isMusicBrainzId(row.mbid))));
const trend = (rows: Interval[]) => Array.isArray(rows) && rows.every(row => row && date(row.date) && count(row.count));

export async function getArtistListeningHistory(user: number, artist: string, period: ArtistHistoryPeriod, signal?: AbortSignal) {
  const response = await privateRead(user, `/api/v1/archive/artists/${artist}/listening/history?period=${period}`, signal) as { data?: ArtistHistory } | null;
  const history = response?.data;
  const tracks = history?.track_listening;
  if (!history || !tracks || !count(history.listens) || !count(history.albums)
      || !count(tracks.plays) || !count(tracks.matched_plays) || !count(tracks.tracks) || !count(tracks.albums)
      || (history.artist_name !== null && typeof history.artist_name !== "string")
      || (history.bucket !== "day" && history.bucket !== "month")
      || (history.from !== null && !date(history.from)) || !date(history.through)
      || !ranks(history.album_rows) || !ranks(tracks.album_rows) || !ranks(tracks.track_rows)
      || !trend(history.album_trend) || !trend(tracks.trend)) {
    throw new LibraryError(502, "Invalid artist listening history.");
  }
  return history;
}

export async function getArtistListening(user: number, artist: string, albums: readonly string[], signal?: AbortSignal) {
  const params = new URLSearchParams();
  for (const id of new Set(albums)) params.append("albums[]", id);
  const query = params.size ? `?${params}` : "";
  const response = await privateRead(user, `/api/v1/archive/artists/${artist}/listening${query}`, signal) as {
    data?: {
      listens?: number; albums?: number; heard?: unknown[];
      track_listening?: { plays?: number; matched_plays?: number; tracks?: number; albums?: number; heard?: unknown[] };
    };
  } | null;
  const { listens, albums: total, heard, track_listening: trackListening } = response?.data ?? {};
  const albumList = (value: unknown): value is string[] => Array.isArray(value)
    && value.every(id => typeof id === "string" && isMusicBrainzId(id) && albums.includes(id));
  if (!count(listens) || !count(total) || listens < total || !albumList(heard)
      || !count(trackListening?.plays) || !count(trackListening.matched_plays) || !count(trackListening.tracks)
      || !count(trackListening.albums) || !albumList(trackListening.heard)
      || trackListening.matched_plays > trackListening.plays || trackListening.tracks > trackListening.matched_plays
      || trackListening.albums > trackListening.matched_plays) {
    throw new LibraryError(502, "Invalid artist listening summary.");
  }
  return {
    listens, albums: total, heard: new Set(heard),
    trackListening: {
      plays: trackListening.plays, matched: trackListening.matched_plays,
      tracks: trackListening.tracks, albums: trackListening.albums, heard: new Set(trackListening.heard),
    },
  };
}
