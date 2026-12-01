import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { respondRecommendation } from "./socialApi";
import { useAuth } from "../auth/AuthProvider";
import { addCopy, editCopy, deleteCopy, deleteListen, getRating, setRating, logListen, isSessionError, type LibraryRecord, type CopyMetadata } from "./libraryApi";

export function usePrivateAction(userId: number) {
  const auth = useAuth();
  const client = useQueryClient();
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function run(operation: () => Promise<unknown>, success: string) {
    if (lock.current || auth.busy || auth.user?.id !== userId) return false;
    lock.current = true; setPending(true); setMessage(""); setError("");
    try { await operation(); setMessage(success); return true; }
    catch (failure) {
      setError(failure instanceof Error ? failure.message : "Request failed. Check the current state before retrying.");
      if (isSessionError(failure)) await auth.refresh();
      return false;
    } finally {
      await client.invalidateQueries({ queryKey: ["library", userId] });
      lock.current = false; setPending(false);
    }
  }
  return { run, disabled: pending || auth.busy, pending, message, error };
}
function Feedback({ action }: { action: ReturnType<typeof usePrivateAction> }) {
  return <>{action.message && <p role="status" className="auth-note">{action.message}</p>}{action.error && <p role="alert" className="auth-error">{action.error}</p>}</>;
}
export function AlbumActivity({ mbid }: { mbid: string }) {
  const auth = useAuth();
  return auth.user ? <OwnedAlbumActivity key={`${auth.user.id}:${mbid}`} userId={auth.user.id} mbid={mbid} /> : null;
}
function OwnedAlbumActivity({ userId, mbid }: { userId: number; mbid: string }) {
  const auth = useAuth();
  const action = usePrivateAction(userId);
  const rating = useQuery({ queryKey: ["library", userId, "rating", mbid], queryFn: ({ signal }) => getRating(userId, mbid, signal), enabled: !auth.busy, retry: false, gcTime: 0 });
  return <div className="archive-controls">
    <button className="auth-secondary" disabled={action.disabled} onClick={() => void action.run(() => logListen(userId, mbid), "Listening event recorded.")}>Log a listen</button>
    {rating.isError ? <><p role="alert" className="auth-error">{rating.error.message}</p><button className="auth-secondary" onClick={() => { if (isSessionError(rating.error)) void auth.refresh(); else void rating.refetch(); }}>Check rating</button></> : <label>Personal rating<select disabled={action.disabled || rating.isPending || rating.isFetching} value={rating.data ?? ""} onChange={event => { const value = event.currentTarget.value; void action.run(() => setRating(userId, mbid, value ? Number(value) : null), "Rating updated."); }}><option value="">Not rated</option>{Array.from({ length: 10 }, (_, i) => <option key={i+1} value={i+1}>{i+1}/10</option>)}</select></label>}
    <Link className="auth-secondary" to={`/friends?album=${encodeURIComponent(mbid)}`}>Recommend to a friend</Link>
    <Feedback action={action} />
  </div>;
}
function CopyForm({ action, submit, initial, label }: { action: ReturnType<typeof usePrivateAction>; submit: (metadata: CopyMetadata) => Promise<boolean>; initial?: LibraryRecord; label: string }) {
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
    void submit({ acquired_on: String(data.get("acquired_on") ?? "") || null, notes: String(data.get("notes") ?? "") || null }).then(ok => { if (ok && !initial) form.reset(); });
  }
  return <form className="archive-controls" onSubmit={onSubmit}><fieldset disabled={action.disabled}>
    <label>Acquired on<input type="date" name="acquired_on" defaultValue={initial?.acquiredOn ?? ""} /></label>
    <label>Notes<textarea name="notes" maxLength={2000} defaultValue={initial?.notes ?? ""} rows={2} /></label>
    <button className="auth-secondary" type="submit">{action.pending ? "Saving…" : label}</button>
  </fieldset></form>;
}
export function AddCollectionCopy({ mbid }: { mbid: string }) {
  const auth = useAuth();
  return auth.user ? <OwnedAddCopy key={`${auth.user.id}:${mbid}`} userId={auth.user.id} mbid={mbid} /> : null;
}
function OwnedAddCopy({ userId, mbid }: { userId: number; mbid: string }) {
  const action = usePrivateAction(userId);
  return <details className="archive-controls"><summary>Add this edition to collection</summary><CopyForm action={action} submit={metadata => action.run(() => addCopy(userId, mbid, metadata), "Copy added to collection.")} label="Add copy"/><Feedback action={action}/></details>;
}
export function RecordActions({ userId, entry, section }: { userId: number; entry: LibraryRecord; section: "listening" | "collection" | "ratings" }) {
  const action = usePrivateAction(userId);
  const [editing, setEditing] = useState<LibraryRecord | null>(null);
  const [confirm, setConfirm] = useState(false);
  const remove = () => section === "collection" ? deleteCopy(userId, entry.key) : section === "listening" ? deleteListen(userId, entry.key) : setRating(userId, String(entry.album.id), null);
  return <div className="library-action">
    {section === "collection" && <><button className="auth-secondary" disabled={action.disabled} onClick={() => setEditing(editing ? null : entry)}>{editing ? "Cancel edit" : "Edit copy"}</button>{editing && <CopyForm initial={editing} action={action} submit={async metadata => { const changes: Partial<CopyMetadata> = {}; if (metadata.acquired_on !== (editing.acquiredOn ?? null)) changes.acquired_on = metadata.acquired_on; if (metadata.notes !== (editing.notes ?? null)) changes.notes = metadata.notes; const ok = await action.run(() => editCopy(userId, entry.key, changes), "Copy updated."); if(ok) setEditing(null); return ok; }} label="Save changes"/>}</>}
    {confirm ? <div className="archive-controls"><p>Remove this {section === "collection" ? "copy" : section === "listening" ? "listen" : "rating"}?</p><button className="auth-secondary" disabled={action.disabled} onClick={() => void action.run(remove, "Removed.")}>Confirm removal</button><button className="auth-secondary" disabled={action.disabled} onClick={() => setConfirm(false)}>Cancel</button></div> : <button className="auth-secondary" disabled={action.disabled} onClick={() => setConfirm(true)}>Remove</button>}
    <Feedback action={action}/>
  </div>;
}

export function RecommendedListen({ userId, recommendationId }: { userId: number; recommendationId: number }) {
  const action = usePrivateAction(userId);
  return <div className="library-action"><button className="auth-secondary" disabled={action.disabled} onClick={() => void action.run(() => respondRecommendation(userId, recommendationId, "listen"), "Listen recorded with recommendation credit.")}>Log recommended listen</button><Feedback action={action}/></div>;
}
