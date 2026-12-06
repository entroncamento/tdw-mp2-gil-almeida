import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { privateRead, privateWrite } from "../library/libraryApi";

type Settings = { visible: boolean; show_bio: boolean };
const endpoint = "/api/v1/library/profile-visibility";

export function PublicProfileSettings({ user }: { user: number }) {
  const client = useQueryClient();
  const key = ["library", user, "profile-visibility"];
  const settings = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => (await privateRead(user, endpoint, signal) as { data: Settings }).data,
  });
  const save = useMutation({
    mutationFn: (input: Settings) => privateWrite(user, endpoint, "PUT", input),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ["public-profile-album-lists", String(user)] }),
        client.invalidateQueries({ queryKey: ["social-comments", "profiles", String(user)] }),
      ]);
    },
  });

  return <section className="music-profile-rotation" aria-labelledby="public-profile-title">
    <header><h2 id="public-profile-title">Public profile</h2>{settings.data?.visible && <Link to={`/profiles/${user}`}>View public profile</Link>}</header>
    {settings.isPending && <p role="status">Loading visibility settings...</p>}
    {settings.isError && <p role="alert">Could not load visibility settings. <button type="button" className="text-action" onClick={() => void settings.refetch()}>Retry</button></p>}
    {settings.data && <form className="archive-controls" key={`${settings.data.visible}:${settings.data.show_bio}`} onSubmit={event => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      save.mutate({ visible: values.has("visible"), show_bio: values.has("bio") });
    }}>
      <label><input type="checkbox" name="visible" defaultChecked={settings.data.visible} /> Show my public profile and allow comments</label>
      <label><input type="checkbox" name="bio" defaultChecked={settings.data.show_bio} /> Show my bio</label>
      <p className="auth-note">Only lists you mark public appear on this page.</p>
      <button className="auth-secondary" disabled={save.isPending}>Save visibility</button>
    </form>}
    {save.isError && <p role="alert" className="auth-error">{save.error.message}</p>}
    {save.isSuccess && <p role="status">Visibility saved.</p>}
  </section>;
}
