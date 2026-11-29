import { useQuery } from "@tanstack/react-query";
import { getAlbum, searchAlbums } from "../services/musicbrainz";

export function useAlbumSearch(query: string, page: number, enabled: boolean) {
  return useQuery({
    queryKey: ["catalogue", "search", query, page],
    queryFn: ({ signal }) => searchAlbums(query, page, signal),
    enabled,
  });
}

export function useAlbumDetails(id: string) {
  return useQuery({
    queryKey: ["catalogue", "album", id],
    queryFn: ({ signal }) => getAlbum(id, signal),
  });
}
