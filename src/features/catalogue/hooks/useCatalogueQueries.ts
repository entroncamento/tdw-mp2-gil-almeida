import type { AlbumScope, ExploreSort } from "../../../types/filters";
import { queryOptions, useQuery } from "@tanstack/react-query";
import {
  getAlbum,
  communityAlbums,
  searchAlbums,
  getReleases,
  getRelease,
  shouldRetryCatalogue,
  catalogueRetryDelay,
  type CatalogueSource,
} from "../services/musicbrainz";

export function useCommunityAlbums(page: number, scope: AlbumScope, sort: ExploreSort, enabled: boolean) {
  return useQuery({
    queryKey: ["catalogue", "community-albums", page, scope, sort],
    queryFn: ({ signal }) => communityAlbums(page, scope, sort, signal),
    enabled,
    staleTime: 30_000,
    refetchInterval: query => query.state.data?.available && !query.state.data.partial ? 60_000 : 20_000,
  });
}

export function useAlbumSearch(
  query: string,
  page: number,
  enabled: boolean,
  scope: AlbumScope = "main",
  source: CatalogueSource = "online",
  sort: ExploreSort = "recent",
) {
  const serverSort = source === "local" ? sort : "recent";
  return useQuery<Awaited<ReturnType<typeof searchAlbums>>, Error>({
    retry: shouldRetryCatalogue,
    retryDelay: catalogueRetryDelay,
    // Do not immediately restart a failed query just by returning to the route.
    retryOnMount: false,
    refetchOnMount: query => query.state.status !== "error",
    queryKey: ["catalogue", "search", query, page, scope, source, serverSort],
    queryFn: ({ signal }) =>
      searchAlbums(query, page, signal, scope, source, serverSort),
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

export function albumReleasesQuery(groupId: string, offset: number) {
  return queryOptions<Awaited<ReturnType<typeof getReleases>>, Error>({
    retry: shouldRetryCatalogue,
    retryDelay: catalogueRetryDelay,
    queryKey: ["catalogue", "releases", groupId, offset],
    queryFn: ({ signal }) =>
      getReleases(groupId, offset, signal),
  });
}

export function useAlbumReleases(groupId: string, offset: number) {
  return useQuery(albumReleasesQuery(groupId, offset));
}
export function useReleaseDetails(id: string, enabled = true) {
  return useQuery<Awaited<ReturnType<typeof getRelease>>, Error>({
    retry: shouldRetryCatalogue,
    retryDelay: catalogueRetryDelay,
    queryKey: ["catalogue", "release", id],
    enabled,
    queryFn: ({ signal }) => getRelease(id, signal),
  });
}
