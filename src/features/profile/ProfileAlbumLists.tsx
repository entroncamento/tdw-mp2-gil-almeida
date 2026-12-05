import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import type { Album } from "../../types/album";
import { AlbumArtwork } from "../catalogue/components/AlbumArtwork";
import { json, libraryAlbum, privateRead, privateWrite } from "../library/libraryApi";
import { AlbumPicker, type AlbumPickerSearch } from "./AlbumPicker";

type ListResponse = { id: number; name: string; is_public?: boolean; albums: unknown[] };
export type ProfileAlbumList = Omit<ListResponse, "albums"> & { albums: Album[] };
type ListDraft = { id?: number; name: string; is_public: boolean; albums: Album[]; searching: boolean; search: AlbumPickerSearch };

const endpoint = "/api/v1/library/profile-album-lists";
const draftKey = (user: number) => `spine:album-list-draft:${user}`;
const emptySearch = { query: "", searchText: "", page: 1 };

function readDraft(user: number): ListDraft | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(draftKey(user)) ?? "null");
    return value && typeof value.name === "string" && Array.isArray(value.albums) && value.search ? value : null;
  } catch {
    return null;
  }
}

function persistDraft(user: number, draft: ListDraft | null) {
  try {
    if (draft) sessionStorage.setItem(draftKey(user), JSON.stringify(draft));
    else sessionStorage.removeItem(draftKey(user));
  } catch {
    // The form still works without browser storage.
  }
}

export function decodeAlbumLists(lists: ListResponse[]): ProfileAlbumList[] {
  return lists.map(list => ({ ...list, albums: list.albums.map(libraryAlbum) }));
}

export function AlbumListCovers({ albums }: { albums: Album[] }) {
  return albums.length ? <ul>{albums.map(album => <li key={album.id}>
    <Link className="music-profile-album" to={`/albums/${album.id}`} state={{ previewAlbum: album }}>
      <AlbumArtwork album={album} />
      <span className="music-profile-caption"><strong>{album.title}</strong><span>{album.artist}</span></span>
    </Link>
  </li>)}</ul> : <p>This list is empty.</p>;
}

export function ProfileAlbumLists({ user }: { user: number }) {
  const client = useQueryClient();
  const key = ["library", user, "profile-album-lists"];
  const [draft, setDraft] = useState(() => readDraft(user));
  const [removeId, setRemoveId] = useState<number>();
  const lists = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => {
      const result = await privateRead(user, endpoint, signal) as { data: { lists: ListResponse[] } };
      return decodeAlbumLists(result.data.lists);
    },
  });

  function change(next: ListDraft | null) {
    persistDraft(user, next);
    setDraft(next);
  }
  function edit(list?: ProfileAlbumList) {
    mutation.reset();
    change({ id: list?.id, name: list?.name ?? "", is_public: list?.is_public ?? false,
      albums: list?.albums ?? [], searching: false, search: emptySearch });
  }

  const mutation = useMutation({
    mutationFn: async (operation: { remove: number } | { save: ListDraft }) => {
      const response = "remove" in operation
        ? await privateWrite(user, `${endpoint}/${operation.remove}`, "DELETE")
        : await privateWrite(user, operation.save.id ? `${endpoint}/${operation.save.id}` : endpoint,
          operation.save.id ? "PUT" : "POST", {
            name: operation.save.name.trim(), is_public: operation.save.is_public,
            albums: operation.save.albums.map(album => album.id),
          });
      const result = await json(response) as { data: { lists: ListResponse[] } };
      return decodeAlbumLists(result.data.lists);
    },
    onSuccess: next => {
      client.setQueryData(key, next);
      void client.invalidateQueries({ queryKey: ["public-profile-album-lists", String(user)] });
      setRemoveId(undefined);
      change(null);
    },
  });

  return <section className="music-profile-rotation" aria-labelledby="profile-album-lists">
    <header>
      <h2 id="profile-album-lists">Album lists</h2>
      {lists.data?.some(list => list.is_public) && <Link to={`/profiles/${user}`}>View public profile ↗</Link>}
      <button type="button" className="auth-secondary" disabled={Boolean(draft) || !lists.data || lists.data.length >= 50} onClick={() => edit()}>New list</button>
    </header>
    {lists.isPending && <p role="status">Loading lists…</p>}
    {lists.isError && <p role="alert">Could not load lists. <button type="button" onClick={() => void lists.refetch()}>Retry</button></p>}
    {draft && <section className="music-profile-editor" aria-label={draft.id ? "Edit album list" : "New album list"}>
      <fieldset disabled={mutation.isPending}>
        <label>List name<input value={draft.name} maxLength={80} onChange={event => change({ ...draft, name: event.currentTarget.value })} /></label>
        <label>Visibility<select value={draft.is_public ? "public" : "private"} onChange={event => change({ ...draft, is_public: event.currentTarget.value === "public" })}>
          <option value="private">Private</option><option value="public">Public</option>
        </select></label>
        <ol className="music-profile-edit-list">{draft.albums.map((album, index) => <li key={album.id}>
          <div className="music-profile-picked-album">
            <span className="music-profile-picker-cover" aria-hidden="true"><AlbumArtwork album={album} /></span>
            <strong>{album.title}</strong>
          </div>
          <div className="music-profile-actions">
            {index > 0 && <button className="auth-secondary" type="button" aria-label={`Move ${album.title} up`} onClick={() => {
              const albums = [...draft.albums];
              albums.splice(index - 1, 2, album, albums[index - 1]);
              change({ ...draft, albums });
            }}>Move up</button>}
            <button type="button" className="auth-secondary" aria-label={`Remove ${album.title}`} onClick={() => change({ ...draft, albums: draft.albums.filter(item => item.id !== album.id) })}>Remove</button>
          </div>
        </li>)}</ol>
        {draft.albums.length < 100 && <button type="button" className="auth-secondary" aria-expanded={draft.searching} onClick={() => change({ ...draft, searching: !draft.searching })}>Add album</button>}
        {draft.searching && draft.albums.length < 100 && <AlbumPicker draft={draft.search} change={fields => change({ ...draft, search: { ...draft.search, ...fields } })}
          usedIds={new Set(draft.albums.map(album => album.id))} choose={album => change({ ...draft, albums: [...draft.albums, album] })} />}
        <div className="music-profile-actions music-profile-save">
          <button type="button" className="auth-submit" disabled={!draft.name.trim()} onClick={() => mutation.mutate({ save: draft })}>Save list</button>
          <button type="button" className="auth-secondary" onClick={() => { mutation.reset(); change(null); }}>Cancel</button>
        </div>
      </fieldset>
    </section>}
    {mutation.isError && <p role="alert">{mutation.error.message}</p>}
    {lists.data?.map(list => <section key={list.id} className="music-profile-rotation profile-album-list">
      <header><h3>{list.name}</h3><span>{list.is_public ? "Public" : "Private"}</span>
        <button type="button" className="auth-secondary" disabled={Boolean(draft) || mutation.isPending} onClick={() => { setRemoveId(undefined); edit(list); }}>Edit list</button>
        <button type="button" className="auth-secondary" disabled={Boolean(draft) || mutation.isPending} onClick={() => { mutation.reset(); setRemoveId(list.id); }}>Delete list</button>
      </header>
      {removeId === list.id && <div className="music-profile-actions">
        <button type="button" className="danger-action" disabled={mutation.isPending} onClick={() => mutation.mutate({ remove: list.id })}>Confirm delete</button>
        <button type="button" className="auth-secondary" disabled={mutation.isPending} onClick={() => setRemoveId(undefined)}>Cancel</button>
      </div>}
      <AlbumListCovers albums={list.albums} />
    </section>)}
  </section>;
}
