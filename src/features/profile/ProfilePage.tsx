import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import type { Album } from "../../types/album";
import { sessionKey, useAuth } from "../auth/AuthProvider";
import type { AuthUser } from "../auth/authApi";
import { avatarPreset, avatarPresets, avatarPresetUrl, type AvatarPreset } from "./avatarPresets";
import { ProfileAvatar } from "./ProfileAvatar";
import { AlbumArtwork } from "../catalogue/components/AlbumArtwork";
import { AlbumPicker } from "./AlbumPicker";
import { PublicProfileSettings } from "./PublicProfileSettings";
import { ProfileAlbumLists } from "./ProfileAlbumLists";
import { readProfileDraft, storeProfileDraft, type ProfileDraft, type ProfileEditorMode } from "./profileDraft";
import { json, libraryAlbum, privateRead, privateWrite } from "../library/libraryApi";
import { ProfileBadges, type ProfileBadge } from "./ProfileBadges";
import "./profile.css";

const slots = ["on_repeat", "changed_my_taste", "hidden_gem", "fourth_favourite"];
type Profile = { canManageUsers: boolean; badges?: ProfileBadge[]; name: string; username: string | null; avatar: AvatarPreset | null; tagline: string | null; featured: Album[]; rotation: Album[] };
type ProfileResponse = { data: { can_manage_users?: boolean; name: string; badges?: ProfileBadge[]; username?: string | null; avatar_preset?: unknown; tagline: string | null; picks: { role: string; album: unknown }[]; rotation: unknown[] } };
const endpoint = "/api/v1/library/liner-notes";
const profileKey = (user: number) => ["library", user, "liner-notes"] as const;

function decodeProfile(response: unknown): Profile {
  const { data } = response as ProfileResponse;
  return {
    name: data.name,
    canManageUsers: data.can_manage_users === true,
    badges: data.badges,
    username: data.username ?? null,
    avatar: avatarPreset(data.avatar_preset),
    tagline: data.tagline,
    featured: slots.flatMap(role => {
      const pick = data.picks.find(item => item.role === role);
      return pick ? [libraryAlbum(pick.album)] : [];
    }),
    rotation: data.rotation.map(libraryAlbum),
  };
}

function AlbumLink({ album, size = 250 }: { album: Album; size?: 250 | 500 }) {
  return <Link className="music-profile-album" to={"/albums/" + album.id} state={{ returnTo: "/profile", previewAlbum: album }}>
    <AlbumArtwork album={album} size={size} />
    <div className="music-profile-caption"><strong>{album.title}</strong><span>{album.artist}</span></div>
  </Link>;
}

function initialDraft(profile: Profile): ProfileDraft {
  return {
    avatar: profile.avatar, bio: profile.tagline ?? "", featured: profile.featured,
    choosing: false, query: "", searchText: "", page: 1,
  };
}

function ProfileEditor({ profile, user, mode, close }: { profile: Profile; user: number; mode: ProfileEditorMode; close: (didSave?: boolean) => void }) {
  const client = useQueryClient();
  const [draft, setDraft] = useState<ProfileDraft>(() => ({ ...initialDraft(profile), ...readProfileDraft(user) }));
  const draftRef = useRef(draft);
  const { avatar, bio, featured, choosing } = draft;

  function change(fields: Partial<ProfileDraft>) {
    const next = { ...draftRef.current, ...fields };
    draftRef.current = next;
    storeProfileDraft(user, next);
    setDraft(next);
  }
  const heading = useRef<HTMLHeadingElement>(null);
  const pickerButton = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const save = useMutation({
    mutationFn: async () => decodeProfile(await json(await privateWrite(user, endpoint, "PUT", {
      ...(mode === "favourites"
        ? { tagline: profile.tagline, featured: featured.map(album => String(album.id)) }
        : { tagline: bio, avatar_preset: avatar, featured: profile.featured.map(album => String(album.id)) }),
    }))),
    onSuccess: next => {
      client.setQueryData(profileKey(user), next);
      client.setQueryData<AuthUser | null>(sessionKey, current =>
        current?.id === user ? { ...current, avatar_preset: next.avatar } : current);
      void client.invalidateQueries({ queryKey: ["public-profile-album-lists"] });
      close(true);
    },
  });

  function closePicker(moveToSave = false) {
    change({ choosing: false });
    requestAnimationFrame(() => (moveToSave ? saveButton.current : pickerButton.current)?.focus());
  }

  return <section className="music-profile-editor" aria-labelledby="profile-edit-heading" onKeyDown={event => {
    if (event.key === "Escape" && choosing && !save.isPending) {
      event.preventDefault();
      closePicker();
    }
  }}>
    <h2 id="profile-edit-heading" ref={heading} tabIndex={-1}>{mode === "favourites" ? "Edit all-time favourites" : "Edit profile"}</h2>
    <fieldset disabled={save.isPending}>
      {mode === "profile" && <>
      <label>Bio <textarea rows={2} maxLength={120} value={bio} onChange={event => change({ bio: event.currentTarget.value })} /></label>
      <fieldset className="profile-preset-picker">
        <legend>Profile picture</legend>
        <div className="profile-preset-options">
          <label>
            <input type="radio" name="avatar-preset" checked={avatar === null} onChange={() => change({ avatar: null })} />
            <ProfileAvatar className="profile-preset-thumb" name={profile.name} />
            <span>Initials</span>
          </label>
          {avatarPresets.map(preset => <label key={preset.id}>
            <input type="radio" name="avatar-preset" checked={avatar === preset.id} onChange={() => change({ avatar: preset.id })} />
            <span className="profile-preset-thumb"><img className="profile-preset-image" src={avatarPresetUrl(preset.id)} alt="" /></span>
            <span>{preset.label}</span>
          </label>)}
        </div>
      </fieldset>
      </>}
      {mode === "favourites" && <section aria-labelledby="edit-four-favourites">
        <h3 id="edit-four-favourites">All-time favourites</h3>
        <p>Pick up to four albums and set their order.</p>
        <ol className="music-profile-edit-list">{featured.map((album, index) => (
          <li key={album.id}>
            <div className="music-profile-picked-album">
              <span className="music-profile-picker-cover" aria-hidden="true"><AlbumArtwork album={album} /></span>
              <div><strong>{album.title}</strong><span>{album.artist}</span></div>
            </div>
            <div className="music-profile-actions">
              {index > 0 && <button className="auth-secondary" type="button" aria-label={"Move " + album.title + " up"} onClick={() => {
                const ordered = [...featured];
                ordered.splice(index - 1, 2, album, ordered[index - 1]);
                change({ featured: ordered });
              }}>Move up</button>}
              <button className="auth-secondary" type="button" aria-label={"Remove " + album.title} onClick={() => change({ featured: featured.filter(item => item.id !== album.id) })}>Remove</button>
            </div>
          </li>
        ))}</ol>
        {featured.length < slots.length && <button className="auth-secondary" ref={pickerButton} type="button"
          aria-expanded={choosing} onClick={() => change({ choosing: !choosing })}>
          Add favourite
        </button>}
        {choosing && featured.length < slots.length && <AlbumPicker draft={draft} change={change}
          usedIds={new Set(featured.map(album => album.id))} choose={album => {
            change({ featured: [...featured, album] });
            closePicker(featured.length + 1 === slots.length);
          }} />}
      </section>}
      <div className="music-profile-actions music-profile-save">
        <button ref={saveButton} className="auth-submit" type="button" onClick={() => save.mutate()}>{save.isPending ? "Saving…" : mode === "favourites" ? "Save favourites" : "Save profile"}</button>
        <button className="auth-secondary" type="button" onClick={() => close()}>Cancel</button>
      </div>
    </fieldset>
    {save.isError && <p role="alert">{save.error.message}</p>}
  </section>;
}

function ProfileForUser({ user }: { user: number }) {
  const [params, setParams] = useSearchParams();
  const [editor, setEditor] = useState<ProfileEditorMode | null>(() => {
    if (params.get("edit") === "1") return "profile";
    const draft = readProfileDraft(user);
    return draft ? draft.editor ?? "profile" : null;
  });
  const editing = editor !== null;
  const [saved, setSaved] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const editorTrigger = useRef<HTMLButtonElement>(null);
  const profile = useQuery({
    queryKey: profileKey(user),
    queryFn: async ({ signal }) => decodeProfile(await privateRead(user, endpoint, signal)),
    gcTime: 0,
  });

  if (!profile.data) return <main className="music-profile"><div className="shell"><h1>Profile</h1>{profile.isError
    ? <p role="alert">{profile.error.message} <button className="auth-secondary" type="button" onClick={() => void profile.refetch()}>Retry</button></p>
    : <p role="status">Loading your profile…</p>}</div></main>;

  const current = profile.data;
  function edit(trigger: HTMLButtonElement, mode: ProfileEditorMode = "profile", chooseFavourite = false) {
    editorTrigger.current = trigger;
    const draft = initialDraft(current);
    storeProfileDraft(user, {
      ...draft, editor: mode, choosing: chooseFavourite,
    });
    setSaved(false);
    setEditor(mode);
  }
  function closeEditor(didSave = false) {
    storeProfileDraft(user, null);
    setSaved(didSave);
    setEditor(null);
    if (params.has("edit")) {
      const next = new URLSearchParams(params);
      next.delete("edit");
      setParams(next, { replace: true });
    }
    requestAnimationFrame(() => (editorTrigger.current?.isConnected ? editorTrigger.current : editButton.current)?.focus());
  }

  return <main className="music-profile">
    <div className="shell">
      <Link to="/account" className="music-profile-back">← Account</Link>
      {saved && <p className="music-profile-saved" role="status">Profile saved.</p>}
      {editor && <ProfileEditor profile={current} user={user} mode={editor} close={closeEditor} />}
      <div className="music-profile-lead">
        <header className="music-profile-identity">
          <ProfileAvatar className="profile-monogram" name={current.name} preset={current.avatar} /><div><h1>{current.name}</h1>
          {current.username && <p className="eyebrow">@{current.username}</p>}
          <ProfileBadges badges={current.badges} />
          {current.tagline && <p className="music-profile-bio">{current.tagline}</p>}
          <button ref={editButton} className="auth-secondary" type="button" disabled={editing} onClick={event => edit(event.currentTarget)}>Edit profile</button>
          <nav className="music-profile-links" aria-label="Profile shortcuts">
            {current.canManageUsers && <Link to="/admin">Backoffice</Link>}
            <Link to="/library?view=collection">Collection</Link>
            <Link to="/archive?view=dna">Music DNA</Link>
            <Link to="/archive?view=yearbook">Yearbook</Link>
          </nav></div>
        </header>
        <section className="music-profile-featured" aria-labelledby="featured-albums-title">
          <header className="profile-favourite-heading">
            <h2 id="featured-albums-title">All-time favourites</h2>
            <button className="auth-secondary" type="button" disabled={editing} onClick={event => edit(event.currentTarget, "favourites")}>Edit favourites</button>
          </header>
          <ul className="profile-favourite-grid">
            {slots.map((role, index) => {
              const album = current.featured[index];
              return <li key={role}>{album ? <AlbumLink album={album} /> :
                <button className="profile-favourite-empty" type="button" disabled={editing} onClick={event => edit(event.currentTarget, "favourites", true)} aria-label={`Choose favourite album ${index + 1}`}>＋</button>}</li>;
            })}
          </ul>
        </section>
      </div>
      <PublicProfileSettings user={user} />
      <ProfileAlbumLists user={user} />
      <section className="music-profile-rotation" aria-labelledby="profile-rotation-title">
        <header><h2 id="profile-rotation-title">In rotation</h2><Link to="/archive?view=diary">Listening Diary ↗</Link></header>
        {current.rotation.length ? <ul>{current.rotation.map(album => <li key={album.id}><AlbumLink album={album} /></li>)}</ul> : <p>Your recent listens will appear here.</p>}
      </section>
    </div>
  </main>;
}

export function ProfilePage() {
  const { user, busy } = useAuth();
  if (busy) return <main className="music-profile"><p className="shell" role="status">Checking session…</p></main>;
  return user ? <ProfileForUser key={user.id} user={user.id} /> : null;
}
