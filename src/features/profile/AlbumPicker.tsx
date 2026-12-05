import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Album } from "../../types/album";
import { AlbumArtwork } from "../catalogue/components/AlbumArtwork";
import { SearchField } from "../catalogue/components/SearchField";
import { MAX_CATALOGUE_PAGES, MUSICBRAINZ_PAGE_SIZE, catalogueRetryDelay, searchProfileAlbums, shouldRetryCatalogue } from "../catalogue/services/musicbrainz";

export type AlbumPickerSearch = { query: string; searchText: string; page: number };

export function AlbumPicker({ choose, usedIds, draft, change }: {
  choose: (album: Album) => void; usedIds: ReadonlySet<Album["id"]>;
  draft: AlbumPickerSearch; change: (fields: Partial<AlbumPickerSearch>) => void;
}) {
  const { query, page, searchText } = draft;
  const picker = useRef<HTMLDivElement>(null);
  const results = useQuery({
    queryKey: ["catalogue", "profile-album-search", query, page],
    queryFn: ({ signal }) => searchProfileAlbums(query, page, signal),
    enabled: Boolean(query),
    retry: shouldRetryCatalogue,
    retryDelay: catalogueRetryDelay,
    staleTime: 60_000,
  });
  useEffect(() => { picker.current?.querySelector("input")?.focus(); }, []);

  return <div className="music-profile-picker" ref={picker}>
    <SearchField value={query} draftValue={searchText} onDraftChange={value => change({ searchText: value })}
      help="Search by album title, artist, or both." onSubmit={value => change({ query: value.trim(), searchText: value.trim(), page: 1 })} />
    {query && <>
      {results.isPending && <p role="status">Searching the catalogue…</p>}
      {results.isError && <p role="alert">Could not search the catalogue. <button className="auth-secondary" type="button" onClick={() => void results.refetch()}>Retry</button></p>}
      {results.data && <>
        {!results.data.items.length && <p>No albums found.</p>}
        <ul>{results.data.items.map(album => (
          <li key={album.id}><button className="auth-secondary" type="button" disabled={usedIds.has(album.id)} onClick={() => choose(album)}>
            <span className="music-profile-picker-cover" aria-hidden="true"><AlbumArtwork album={album} /></span>
            <span className="music-profile-picker-meta"><strong>{album.title}</strong>
              <span>{album.artist}{album.year ? " · " + album.year : ""}{usedIds.has(album.id) && " · Already added"}</span>
            </span>
          </button></li>
        ))}</ul>
        {(page > 1 || results.data.total > page * MUSICBRAINZ_PAGE_SIZE) && <div className="music-profile-actions">
          <button className="auth-secondary" type="button" disabled={page === 1} onClick={() => change({ page: page - 1 })}>Previous results</button>
          <button className="auth-secondary" type="button" disabled={page >= MAX_CATALOGUE_PAGES || results.data.total <= page * MUSICBRAINZ_PAGE_SIZE} onClick={() => change({ page: page + 1 })}>Next results</button>
        </div>}
      </>}
    </>}
  </div>;
}
