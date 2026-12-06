import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { json, LibraryError, request } from "../library/libraryApi";
import { SocialComments } from "../library/SocialComments";
import { AlbumListCovers, decodeAlbumLists } from "./ProfileAlbumLists";
import { ProfileAvatar } from "./ProfileAvatar";
import { avatarPreset } from "./avatarPresets";
import "./profile.css";

export function PublicAlbumListsProfile() {
  const { userId = "", username } = useParams();
  const valid = username === undefined ? /^[1-9][0-9]{0,17}$/.test(userId) : /^[A-Za-z0-9_]{3,30}$/.test(username);
  const endpoint = username === undefined
    ? `/api/v1/profiles/${userId}/album-lists`
    : `/api/v1/users/${encodeURIComponent(username)}/profile`;
  const profile = useQuery({
    queryKey: username === undefined ? ["public-profile-album-lists", userId] : ["public-profile-album-lists", "username", username.toLowerCase()],
    enabled: valid,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: "always",
    queryFn: async ({ signal }) => {
      const result = await json(await request(endpoint, { signal })) as {
        data: { id: number; name: string; avatar_preset: unknown; username?: string | null; bio?: string | null; lists: Parameters<typeof decodeAlbumLists>[0] };
      };
      return { id: result.data.id, name: result.data.name, username: result.data.username, bio: result.data.bio, avatar: avatarPreset(result.data.avatar_preset), lists: decodeAlbumLists(result.data.lists) };
    },
  });
  const missing = !valid || (profile.error instanceof LibraryError && profile.error.status === 404);

  return <main className="music-profile"><div className="shell">
    {missing ? <><h1>Profile unavailable</h1><p>This profile is private or unavailable.</p></> : profile.isError ? <p role="alert">Could not load the profile. <button type="button" onClick={() => void profile.refetch()}>Retry</button></p>
      : profile.isPending ? <p role="status">Loading profile…</p> : <>
        <header className="music-profile-identity">
          <ProfileAvatar className="profile-monogram" name={profile.data.name} preset={profile.data.avatar} />
          <h1>{profile.data.name}</h1>
          {profile.data.username && <p className="eyebrow">@{profile.data.username}</p>}
          {profile.data.bio && <p className="intro-copy">{profile.data.bio}</p>}
        </header>
        {profile.data.lists.length > 0 && <h2>Album lists</h2>}
        {profile.data.lists.map(list => <section key={list.id} className="music-profile-rotation profile-album-list">
          <h3>{list.name}</h3>
          <AlbumListCovers albums={list.albums} />
        </section>)}
        <SocialComments kind="profiles" target={String(profile.data.id)} />
      </>}
  </div></main>;
}
