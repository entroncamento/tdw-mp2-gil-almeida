import type { AlbumScope } from "../../../types/filters";
import { useQuery } from "@tanstack/react-query";
import { getAlbum, searchAlbums, getReleases, getRelease } from "../services/musicbrainz";

export function useAlbumSearch(query: string, page: number, enabled: boolean, scope: AlbumScope = "main") {
  return useQuery({
    queryKey: ["catalogue", "search", query, page, scope],
    queryFn: ({ signal }) => searchAlbums(query, page, signal, scope),
    enabled,
  });
}

export function useAlbumDetails(id: string) {
  return useQuery({
    queryKey: ["catalogue", "album", id],
    queryFn: ({ signal }) => getAlbum(id, signal),
  });
}

export function useAlbumReleases(groupId: string, offset: number) {
  return useQuery({
    queryKey: ["catalogue", "releases", groupId, offset],
    queryFn: ({ signal }) => getReleases(groupId, offset, signal),
  });
}

export function useReleaseDetails(id: string) {
  return useQuery({
    queryKey: ["catalogue", "release", id],
    queryFn: ({ signal }) => getRelease(id, signal),
  });
}
