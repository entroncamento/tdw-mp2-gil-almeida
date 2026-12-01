import type { AlbumScope } from "../../../types/filters";
import { useQuery } from "@tanstack/react-query";
import {
  getAlbum,
  searchAlbums,
  getReleases,
  getRelease,
  shouldRetryCatalogue,
  catalogueRetryDelay,
  type CatalogueSource,
} from "../services/musicbrainz";

export function useAlbumSearch(
  query: string,
  page: number,
  enabled: boolean,
  scope: AlbumScope = "main",
  source: CatalogueSource = "online",
) {
  return useQuery<Awaited<ReturnType<typeof searchAlbums>>, Error>({
    retry: shouldRetryCatalogue,
    retryDelay: catalogueRetryDelay,
    // Do not immediately restart a failed query just by returning to the route.
    retryOnMount: false,
    refetchOnMount: query => query.state.status !== "error",
    queryKey: ["catalogue", "search", query, page, scope, source],
    queryFn: ({ signal }) =>
      searchAlbums(query, page, signal, scope, source),
    enabled,
  });
}

export function useAlbumDetails(id: string) {
  return useQuery<Awaited<ReturnType<typeof getAlbum>>, Error>({
    retry: shouldRetryCatalogue,
    retryDelay: catalogueRetryDelay,
    queryKey: ["catalogue", "album", id],
    queryFn: ({ signal }) => getAlbum(id, signal),
  });
}

export function useAlbumReleases(
  groupId: string,
  offset: number,
) {
  return useQuery<Awaited<ReturnType<typeof getReleases>>, Error>({
    retry: shouldRetryCatalogue,
    retryDelay: catalogueRetryDelay,
    queryKey: ["catalogue", "releases", groupId, offset],
    queryFn: ({ signal }) =>
      getReleases(groupId, offset, signal),
  });
}

export function useReleaseDetails(id: string) {
  return useQuery<Awaited<ReturnType<typeof getRelease>>, Error>({
    retry: shouldRetryCatalogue,
    retryDelay: catalogueRetryDelay,
    queryKey: ["catalogue", "release", id],
    queryFn: ({ signal }) => getRelease(id, signal),
  });
}
