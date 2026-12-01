import { useRef, useState } from "react";
import { useFeedback } from "../../components/ui/Feedback";
import { Link, useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import { getSaved, setSaved, isSessionError } from "./libraryApi";

export function WishlistButton({ mbid, initialSaved, onChanged }: { mbid: string; initialSaved?: boolean; onChanged?: (saved: boolean) => void }) {
  const auth = useAuth();
  const location = useLocation();
  if (auth.status === "disabled") return null;
  if (auth.status === "guest") return <Link className="auth-secondary" to="/login" state={{ returnTo: location.pathname + location.search }}>Sign in to save</Link>;
  if (auth.status !== "authenticated" || !auth.user) return <p className="auth-note">Check your account to save albums.</p>;
  return <OwnedWishlistButton key={`${auth.user.id}:${mbid}`} userId={auth.user.id} mbid={mbid} initialSaved={initialSaved} onChanged={onChanged} />;
}
function OwnedWishlistButton({ userId, mbid, initialSaved, onChanged }: { userId: number; mbid: string; initialSaved?: boolean; onChanged?: (saved: boolean) => void }) {
  const auth = useAuth();
  const client = useQueryClient();
  const notify = useFeedback();
  const key = ["library", userId, "saved", mbid] as const;
  const state = useQuery({ queryKey: key, queryFn: ({ signal }) => getSaved(userId, mbid, signal), enabled: initialSaved === undefined && !auth.busy, retry: false, staleTime: 0, gcTime: 0 });
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const saved = initialSaved ?? state.data;
  async function toggle() {
    if (lock.current || auth.busy || saved === undefined) return;
    lock.current = true; setPending(true); setError("");
    try {
      await setSaved(userId, mbid, !saved);
      onChanged?.(!saved);
      notify(saved ? "Removed from your listening queue." : "Saved to your listening queue.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to save album.");
      if (isSessionError(failure)) await auth.refresh();
    } finally {
      // Re-read even on an ambiguous network failure: the write may have succeeded.
      await client.invalidateQueries({ queryKey: ["library", userId] });
      lock.current = false; setPending(false);
    }
  }
  if (initialSaved === undefined && state.isError) return <div><p role="alert" className="auth-error">{state.error.message}</p><button className="auth-secondary" type="button" disabled={auth.busy} onClick={() => { if (isSessionError(state.error)) void auth.refresh(); else void state.refetch(); }}>Retry</button></div>;
  return <div className="library-action"><button className="auth-secondary" type="button" aria-pressed={saved ?? false} disabled={pending || auth.busy || saved === undefined} onClick={() => void toggle()}>{pending ? "Saving…" : saved === undefined ? "Checking…" : saved ? "✓ Saved · remove" : "+ Save to listen"}</button>{error && <p className="auth-error" role="alert">{error}</p>}</div>;
}
