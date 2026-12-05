import { RatingStars } from "./RatingStars";
import { useRef, useState, type FormEvent } from "react";
import { ActionDialog } from "../../components/ui/ActionDialog";
import { useFeedback } from "../../components/ui/Feedback";
import { Link } from "react-router-dom";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { respondRecommendation } from "./socialApi";
import { useAuth } from "../auth/AuthProvider";
import { addCopy, editCopy, deleteCopy, deleteListen, getRating, setRating, logListen, isSessionError, type LibraryRecord, type CopyMetadata } from "./libraryApi";

export function usePrivateAction(userId: number) {
  const auth = useAuth();
  const client = useQueryClient();
  const notify = useFeedback();
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function run(operation: () => Promise<unknown>, success: string) {
    if (lock.current || auth.busy || auth.user?.id !== userId) return false;
    lock.current = true; setPending(true); setMessage(""); setError("");
    try { await operation(); setMessage(success); notify(success); return true; }
    catch (failure) {
      const text = failure instanceof Error ? failure.message : "Request failed. Check the current state before retrying.";
      setError(text); notify(text, true);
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
function useCreateAttempt<T>(userId: number, operation: string, target: string | number, action: ReturnType<typeof usePrivateAction>, create: (input: T, key: string) => Promise<unknown>, success: string) {
  type Attempt = { input: T; key: string };
  const client = useQueryClient();
  const cacheKey = ["library", userId, "create-attempt", operation, target];
  const { data: failed } = useQuery<Attempt | null>({ queryKey: cacheKey, queryFn: skipToken });

  async function submit(input: T, retry = false) {
    let attempt: Attempt | undefined;
    const ok = await action.run(() => {
      attempt = retry && failed ? failed : { input, key: crypto.randomUUID() };
      client.setQueryData(cacheKey, attempt);
      return create(attempt.input, attempt.key);
    }, success);
    if (ok && client.getQueryData<Attempt>(cacheKey)?.key === attempt?.key) {
      client.setQueryData(cacheKey, null);
    }
    return ok;
  }

  return { failed, submit, clear: () => client.setQueryData(cacheKey, null) };
}
export function AlbumActivity({ mbid }: { mbid: string }) {
  const auth = useAuth();
  return auth.user ? <OwnedAlbumActivity key={`${auth.user.id}:${mbid}`} userId={auth.user.id} mbid={mbid} /> : null;
}
function OwnedAlbumActivity({ userId, mbid }: { userId: number; mbid: string }) {
  const auth = useAuth();
  const action = usePrivateAction(userId);
  const attempt = useCreateAttempt(userId, "listen", mbid, action, (_: undefined, key) => logListen(userId, mbid, key), "Listening event recorded.");
  const rating = useQuery({ queryKey: ["library", userId, "rating", mbid], queryFn: ({ signal }) => getRating(userId, mbid, signal), enabled: !auth.busy, retry: false, gcTime: 0 });
  return <div className="archive-controls album-activity">
    <button className="auth-secondary" type="button" disabled={action.disabled} onClick={() => void attempt.submit(undefined, Boolean(attempt.failed))}>{action.pending ? "Saving…" : attempt.failed ? "Retry logging listen" : "+ Log a listen"}</button>
    {attempt.failed && <button className="text-action" type="button" disabled={action.disabled} onClick={() => void attempt.submit(undefined)}>Log a new listen</button>}
    {rating.isError ? <><p role="alert" className="auth-error">{rating.error.message}</p><button className="auth-secondary" onClick={() => { if (isSessionError(rating.error)) void auth.refresh(); else void rating.refetch(); }}>Check rating</button></> : <div className="rating-control"><p>Personal rating <strong>{rating.isPending ? "Checking…" : rating.data == null ? "Not rated" : `${rating.data / 2}/5`}</strong></p><RatingStars score={rating.data} disabled={action.disabled || rating.isPending || rating.isFetching} onRate={score => void action.run(() => setRating(userId, mbid, score), "Rating updated.")} />{rating.data != null && <button className="text-action" type="button" disabled={action.disabled || rating.isFetching} onClick={() => void action.run(() => setRating(userId, mbid, null), "Rating cleared.")}>Clear rating</button>}</div>}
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
    <label>Notes<textarea name="notes" maxLength={2000} defaultValue={initial?.notes ?? ""} rows={4} /></label>
    <button className="auth-submit" type="submit">{action.pending ? "Saving…" : label}</button>
  </fieldset></form>;
}
export function AddCollectionCopy({ mbid, editionLabel }: { mbid: string; editionLabel?: string }) {
  const auth = useAuth();
  return auth.user ? <OwnedAddCopy key={`${auth.user.id}:${mbid}`} userId={auth.user.id} mbid={mbid} editionLabel={editionLabel} /> : null;
}
function OwnedAddCopy({ userId, mbid, editionLabel }: { userId: number; mbid: string; editionLabel?: string }) {
  const action = usePrivateAction(userId);
  const attempt = useCreateAttempt(userId, "copy", mbid, action, (metadata: CopyMetadata, key) => addCopy(userId, mbid, metadata, key), "Copy added to collection.");
  const [open, setOpen] = useState(false);
  async function submit(metadata: CopyMetadata, retry = false) {
    const ok = await attempt.submit(metadata, retry);
    if (ok) setOpen(false);
    return ok;
  }
  return <div className="archive-controls">
    <button className="auth-submit" type="button" disabled={action.disabled} onClick={() => setOpen(true)}>+ Add this edition to collection</button>
    {open && <ActionDialog title="Add a physical copy" busy={action.pending} onClose={() => setOpen(false)}>
      {editionLabel && <p className="intro-copy">{editionLabel}</p>}
      <p className="auth-note">Each copy is independent. Date and notes are optional.</p>
      {attempt.failed ? <div className="auth-actions">
        <button className="auth-submit" type="button" disabled={action.disabled} onClick={() => void submit(attempt.failed!.input, true)}>{action.pending ? "Saving…" : "Retry adding copy"}</button>
        <button className="text-action" type="button" disabled={action.disabled} onClick={attempt.clear}>Start a new copy</button>
      </div> : <CopyForm action={action} submit={submit} label="Add copy"/>}
      <Feedback action={action}/>
    </ActionDialog>}
  </div>;
}
export function RecordActions({ userId, entry, section }: { userId: number; entry: LibraryRecord; section: "listening" | "collection" | "ratings" }) {
  const action = usePrivateAction(userId);
  const [editing, setEditing] = useState<LibraryRecord | null>(null);
  const [confirm, setConfirm] = useState(false);
  const remove = () => section === "collection" ? deleteCopy(userId, entry.key) : section === "listening" ? deleteListen(userId, entry.key) : setRating(userId, String(entry.album.id), null);
  return <div className="library-action">
    {section === "collection" && <><button className="auth-secondary" disabled={action.disabled} onClick={() => setEditing(editing ? null : entry)}>{editing ? "Cancel edit" : "Edit copy"}</button>{editing && <ActionDialog title="Edit physical copy" busy={action.pending} onClose={() => setEditing(null)}><CopyForm initial={editing} action={action} submit={async metadata => { const changes: Partial<CopyMetadata> = {}; if (metadata.acquired_on !== (editing.acquiredOn ?? null)) changes.acquired_on = metadata.acquired_on; if (metadata.notes !== (editing.notes ?? null)) changes.notes = metadata.notes; const ok = await action.run(() => editCopy(userId, entry.key, changes), "Copy updated."); if(ok) setEditing(null); return ok; }} label="Save changes"/><Feedback action={action}/></ActionDialog>}</>}
    <button className="text-action" disabled={action.disabled} onClick={() => setConfirm(true)}>Remove {section === "collection" ? "copy" : section === "listening" ? "listen" : "rating"}</button>{confirm && <ActionDialog title="Confirm removal" busy={action.pending} onClose={() => setConfirm(false)}><p>Remove this {section === "collection" ? "copy" : section === "listening" ? "listen" : "rating"} of {entry.album.title}? This does not remove the album from the catalogue.</p><div className="auth-actions"><button className="auth-secondary" disabled={action.disabled} onClick={() => setConfirm(false)}>Cancel</button><button className="danger-action" disabled={action.disabled} onClick={() => void action.run(remove, "Removed.").then(ok => { if(ok) setConfirm(false); })}>Remove</button></div><Feedback action={action}/></ActionDialog>}
    <Feedback action={action}/>
  </div>;
}

export function RecommendedListen({ userId, recommendationId, sharedAction, label = "Log recommended listen" }: {
  userId: number; recommendationId: number; sharedAction?: ReturnType<typeof usePrivateAction>; label?: string;
}) {
  const ownAction = usePrivateAction(userId);
  const action = sharedAction ?? ownAction;
  const attempt = useCreateAttempt(userId, "recommended-listen", recommendationId, action,
    (_: undefined, key) => respondRecommendation(userId, recommendationId, "listen", key), "Listen recorded with recommendation credit.");
  return <div className="library-action">
    <button className="auth-secondary" type="button" disabled={action.disabled} onClick={() => void attempt.submit(undefined, Boolean(attempt.failed))}>{attempt.failed ? "Retry logging listen" : label}</button>
    {attempt.failed && <button className="text-action" type="button" disabled={action.disabled} onClick={() => void attempt.submit(undefined)}>Log a new listen</button>}
    {!sharedAction && <Feedback action={action}/>}
  </div>;
}
