import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { json, LibraryError, request } from "../library/libraryApi";
import { AlbumListCovers, decodeAlbumLists } from "./ProfileAlbumLists";
import { ProfileAvatar } from "./ProfileAvatar";
import { avatarPreset } from "./avatarPresets";
import "./profile.css";

export function PublicAlbumListsProfile() {
  const { userId = "" } = useParams();
  const valid = /^[1-9][0-9]{0,17}$/.test(userId);
  const profile = useQuery({
    queryKey: ["public-profile-album-lists", userId],
    enabled: valid,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: "always",
    queryFn: async ({ signal }) => {
      const result = await json(await request(`/api/v1/profiles/${userId}/album-lists`, { signal })) as {
        data: { name: string; avatar_preset: unknown; lists: Parameters<typeof decodeAlbumLists>[0] };
      };
      return { name: result.data.name, avatar: avatarPreset(result.data.avatar_preset), lists: decodeAlbumLists(result.data.lists) };
    },
  });
  const missing = !valid || (profile.error instanceof LibraryError && profile.error.status === 404);

  return <main className="music-profile"><div className="shell">
    {missing ? <h1>No public album lists</h1> : profile.isError ? <p role="alert">Could not load the profile. <button type="button" onClick={() => void profile.refetch()}>Retry</button></p>
      : profile.isPending ? <p role="status">Loading profile…</p> : <>
        <header className="music-profile-identity">
          <ProfileAvatar className="profile-monogram" name={profile.data.name} preset={profile.data.avatar} />
          <h1>{profile.data.name}</h1>
        </header>
        <h2>Album lists</h2>
        {profile.data.lists.map(list => <section key={list.id} className="music-profile-rotation profile-album-list">
          <h3>{list.name}</h3>
          <AlbumListCovers albums={list.albums} />
        </section>)}
      </>}
  </div></main>;
}
