import { useState } from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { json, privateWrite, request } from "../library/libraryApi";
import { ProfileAvatar } from "../profile/ProfileAvatar";
import { avatarPreset } from "../profile/avatarPresets";

type Comment = { id: number; author_id: number; name: string; avatar_preset: unknown; body: string };
type Page = { items: Comment[]; next_before: number | null };
type Target = { kind: "albums" | "profiles"; target: string };

export function SocialComments(props: Target) {
  const { user } = useAuth();
  return <Comments key={`${props.kind}:${props.target}:${user?.id ?? "guest"}`} {...props} />;
}

function Comments({ kind, target }: Target) {
  const auth = useAuth();
  const location = useLocation();
  const client = useQueryClient();
  const [body, setBody] = useState("");
  const endpoint = `/api/v1/comments/${kind}/${encodeURIComponent(target)}`;
  const key = ["social-comments", kind, target];
  const comments = useInfiniteQuery({
    queryKey: key,
    initialPageParam: null as number | null,
    getNextPageParam: (page: Page) => page.next_before,
    queryFn: async ({ pageParam, signal }): Promise<Page> => {
      const response = await request(endpoint + (pageParam === null ? "" : `?before=${pageParam}`), { signal });
      return (await json(response) as { data: Page }).data;
    },
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: async (operation: { body: string } | { remove: number }) => {
      if (!auth.user) throw new Error("Sign in to manage comments.");
      if ("remove" in operation) return privateWrite(auth.user.id, `${endpoint}/${operation.remove}`, "DELETE");
      return privateWrite(auth.user.id, endpoint, "POST", operation);
    },
    onSuccess: async (_, operation) => {
      if ("body" in operation) setBody("");
      await client.invalidateQueries({ queryKey: key });
    },
  });
  const items = comments.data?.pages.flatMap(page => page.items) ?? [];

  return <section className="social-comments social-panel" aria-label="Comments">
    <h2>Comments</h2>
    {auth.user ? <form className="archive-controls" onSubmit={event => {
      event.preventDefault();
      if (body.trim()) mutation.mutate({ body: body.trim() });
    }}>
      <label>Write a public comment<textarea required maxLength={1000} rows={3} value={body} onChange={event => setBody(event.currentTarget.value)} /></label>
      <button className="auth-secondary" disabled={auth.busy || mutation.isPending || !body.trim()}>Post comment</button>
    </form> : auth.status === "guest" && <Link to="/login" state={{ returnTo: location.pathname + location.search }}>Sign in to comment</Link>}
    {mutation.isError && <p role="alert" className="auth-error">{mutation.error.message}</p>}
    {comments.isPending && <p role="status">Loading comments...</p>}
    {comments.isError && <p role="alert">Could not load comments. <button className="text-action" type="button" onClick={() => void comments.refetch()}>Retry</button></p>}
    {comments.isSuccess && items.length === 0 && <p className="auth-note">No comments yet.</p>}
    <ul className="social-list">{items.map(comment => {
      const canRemove = auth.user && (auth.user.id === comment.author_id || (kind === "profiles" && String(auth.user.id) === target));
      return <li key={comment.id}><div>
        <strong><ProfileAvatar className="social-avatar" name={comment.name} preset={avatarPreset(comment.avatar_preset)} />{comment.name}</strong>
        <p className="social-comment-body">{comment.body}</p>
      </div>{canRemove && <button className="text-action" type="button" disabled={mutation.isPending || auth.busy} onClick={() => mutation.mutate({ remove: comment.id })}>Remove comment</button>}</li>;
    })}</ul>
    {comments.hasNextPage && <button className="auth-secondary" type="button" disabled={comments.isFetching} onClick={() => void comments.fetchNextPage()}>Load older comments</button>}
  </section>;
}
