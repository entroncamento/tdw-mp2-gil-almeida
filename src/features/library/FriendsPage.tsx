import { useState, type FormEvent } from "react";
import { ActionDialog } from "../../components/ui/ActionDialog";
import { useFeedback } from "../../components/ui/Feedback";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import { usePrivateAction } from "./LibraryActions";
import { getFriendCode, friends, recommendations, rotateFriendCode, inviteFriend, acceptFriend, removeFriend, sendRecommendation, respondRecommendation, suggestions } from "./socialApi";
import { isMusicBrainzId } from "../../utils/musicbrainzId";
import { isSessionError } from "./libraryApi";
import { AlbumArtwork } from "../catalogue/components/AlbumArtwork";

export function FriendsPage() {
  const auth = useAuth();
  return auth.user ? <FriendsForUser key={auth.user.id} userId={auth.user.id} /> : null;
}
function Pager({ offset, next, change }: { offset: number; next: number | null; change: (value: number) => void }) {
  return (offset > 0 || next !== null) ? <div className="edition-pagination"><button disabled={offset === 0} onClick={() => change(Math.max(0, offset - 25))}>Previous</button><button disabled={next === null} onClick={() => { if (next !== null) change(next); }}>Next</button></div> : null;
}
function FriendsForUser({ userId }: { userId: number }) {
  const auth = useAuth();
  const action = usePrivateAction(userId);
  const notify = useFeedback();
  const [removing, setRemoving] = useState<{id: number; name: string} | null>(null);
  const [params, setParams] = useSearchParams();
  const mbid = params.get("album") ?? "";
  const selecting = isMusicBrainzId(mbid);
  const [friendOffset, setFriendOffset] = useState(0);
  const [recOffset, setRecOffset] = useState(0);
  const [direction, setDirection] = useState<"incoming" | "outgoing">("incoming");
  const code = useQuery({ queryKey: ["library", userId, "social", "code"], queryFn: ({ signal }) => getFriendCode(userId, signal), enabled: !auth.busy, retry: false, gcTime: 0 });
  const people = useQuery({ queryKey: ["library", userId, "social", "friends", friendOffset], queryFn: ({ signal }) => friends(userId, friendOffset, signal), enabled: !auth.busy, retry: false, gcTime: 0 });
  const recs = useQuery({ queryKey: ["library", userId, "social", "recommendations", direction, recOffset], queryFn: ({ signal }) => recommendations(userId, direction, recOffset, signal), enabled: !auth.busy, retry: false, gcTime: 0 });
  const suggested = useQuery({ queryKey: ["library", userId, "social", "suggestions"], queryFn: ({ signal }) => suggestions(userId, signal), enabled: !auth.busy, retry: false, gcTime: 0 });
  function errorBlock(error: Error, retry: () => void) {
    return <div><p className="auth-error" role="alert">{error.message}</p><button className="auth-secondary" disabled={auth.busy} onClick={() => { if (isSessionError(error)) void auth.refresh(); else retry(); }}>Retry</button></div>;
  }
  async function copyCode() {
    if (!code.data) return;
    try { await navigator.clipboard.writeText(code.data); notify("Invite code copied."); }
    catch { notify("Copy unavailable. Select the code and copy it manually.", true); }
  }
  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const input = new FormData(form);
    void action.run(() => inviteFriend(userId, String(input.get("code") ?? "").trim()), "Friend request sent or already exists.").then(ok => { if (ok) { form.reset(); setFriendOffset(0); } });
  }
  function recommend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const input = new FormData(event.currentTarget);
    void action.run(() => sendRecommendation(userId, Number(input.get("friend")), mbid, String(input.get("message") ?? "")), "Recommendation sent or already exists.").then(ok => { if(ok) { setParams({}); setRecOffset(0); setDirection("outgoing"); } });
  }
  return <main className="shell social-page">
    <header className="social-heading"><p className="eyebrow">LISTENING CIRCLE / FRIENDS</p><h1>Passed hand to hand.</h1><p className="intro-copy">Recommendations from people whose taste you trust.</p></header>
    {action.message && <p role="status" className="social-feedback">{action.message}</p>}{action.error && <p role="alert" className="auth-error">{action.error}</p>}
    {auth.busy ? <p role="status">Checking account…</p> : <>
    {selecting && <div className="recommendation-banner" role="status"><p>Ready to recommend a record. Choose an accepted friend in Your connections.</p><Link to={`/albums/${mbid}`}>View selected record</Link></div>}
    <div className="social-grid"><section className="social-panel social-inbox"><h2>Recommendations</h2><div className="library-tabs">{(["incoming", "outgoing"] as const).map(value => <button key={value} aria-pressed={direction === value} onClick={() => { setDirection(value); setRecOffset(0); }}>{value === "incoming" ? "Received" : "Sent"}</button>)}</div>
      {recs.isPending ? <p role="status">Loading…</p> : recs.isError ? errorBlock(recs.error, () => void recs.refetch()) : <>
      {!recs.data.items.length && <p className="auth-note">No recommendations on this page.</p>}
      <ul className="social-list">{recs.data.items.map(rec => <li key={rec.id} className="recommendation-row"><Link to={`/albums/${rec.album.id}`} className="library-artwork"><AlbumArtwork album={rec.album}/></Link><div><h3><Link to={`/albums/${rec.album.id}`}>{rec.album.title}</Link></h3><p>{rec.album.artist}</p><p className="auth-note">{direction === "incoming" ? `From ${rec.sender}` : `To ${rec.recipient}`} · {rec.status}</p>{rec.message && <p className="copy-notes">{rec.message}</p>}</div>
      {direction === "incoming" && rec.status !== "dismissed" && <div className="auth-actions">{(rec.status === "pending" || rec.status === "saved") && <button className="auth-secondary" disabled={action.disabled} onClick={() => void action.run(() => respondRecommendation(userId, rec.id, "save"), "Saved to listening queue.")}>{rec.status === "saved" ? "Save again" : "Save to queue"}</button>}<button className="auth-secondary" disabled={action.disabled} onClick={() => void action.run(() => respondRecommendation(userId, rec.id, "listen"), "Listen recorded with recommendation credit.")}>Log a listen</button>{rec.status === "pending" && <button className="auth-secondary" disabled={action.disabled} onClick={() => void action.run(() => respondRecommendation(userId, rec.id, "dismiss"), "Recommendation dismissed.")}>Dismiss</button>}</div>}</li>)}</ul>
      <Pager offset={recOffset} next={recs.data.nextOffset} change={setRecOffset}/></>}
    </section>

    <aside className="social-circle"><section className="social-panel"><h2>Your invite code</h2><p className="auth-note">Share only with people you want to connect with. Generating a new code invalidates the previous one.</p>
      {code.isPending ? <p role="status">Loading…</p> : code.isError ? errorBlock(code.error, () => void code.refetch()) : <>{code.data && <div className="archive-controls"><label>Your code<input readOnly value={code.data} onFocus={event => event.currentTarget.select()} /></label><button className="auth-secondary" type="button" onClick={() => void copyCode()}>Copy code</button></div>}<button className="auth-secondary" disabled={action.disabled} onClick={() => void action.run(() => rotateFriendCode(userId), "Invite code generated.")}>{code.data ? "Generate new code" : "Generate invite code"}</button></>}
      <form className="archive-controls" onSubmit={invite}><fieldset disabled={action.disabled}><label>Friend's invite code<input name="code" required maxLength={36} autoComplete="off" /></label><button className="auth-submit" type="submit">Send friend request</button></fieldset></form>
    </section>
    <section className="social-panel"><h2>Your connections</h2>
      {people.isPending ? <p role="status">Loading…</p> : people.isError ? errorBlock(people.error, () => void people.refetch()) : <>
      {!people.data.items.length && <p className="auth-note">No connections on this page.</p>}
      <ul className="social-list">{people.data.items.map(friend => <li key={friend.id}><div><strong>{friend.name}</strong><p className="auth-note">{friend.status === "incoming" ? "Request received" : friend.status === "outgoing" ? "Request sent" : "Connected"}</p></div><div className="auth-actions">{friend.status === "incoming" && <button className="auth-secondary" disabled={action.disabled} onClick={() => void action.run(() => acceptFriend(userId, friend.id), "Friend request accepted.")}>Accept</button>}<button className="auth-secondary" disabled={action.disabled} onClick={() => { setRemoving({ id: friend.id, name: friend.name }); }}>{friend.status === "incoming" ? "Decline" : friend.status === "outgoing" ? "Cancel request" : "Remove friend"}</button></div></li>)}</ul>
      {selecting && <form className="archive-controls" onSubmit={recommend}><fieldset disabled={action.disabled || !people.data.items.some(friend => friend.status === "accepted")}><h3>Recommend selected album</h3><Link to={`/albums/${mbid}`}>View album</Link><label>Choose a friend<select name="friend" required defaultValue=""><option value="" disabled>Select friend on this page</option>{people.data.items.filter(friend => friend.status === "accepted").map(friend => <option key={friend.id} value={friend.id}>{friend.name}</option>)}</select></label><label>Message (optional)<textarea name="message" maxLength={500} rows={3}/></label><button className="auth-submit" type="submit">Send recommendation</button></fieldset><button type="button" className="auth-secondary" onClick={() => setParams({})}>Cancel recommendation</button></form>}
      <Pager offset={friendOffset} next={people.data.nextOffset} change={setFriendOffset}/></>}
    </section>
    </aside>
    </div><section className="social-panel"><h2>Explore similar albums</h2><p className="auth-note">Local catalogue matches based on genres of albums you rated 8/10 or higher.</p>
      {suggested.isPending ? <p role="status">Loading…</p> : suggested.isError ? errorBlock(suggested.error, () => void suggested.refetch()) : <>{!suggested.data.length && <p className="auth-note">No matches yet. Rate albums and explore more of the catalogue.</p>}<ul className="social-list">{suggested.data.map(item => <li key={item.album.id}><div><strong><Link to={`/albums/${item.album.id}`}>{item.album.title}</Link></strong><p>{item.album.artist}</p></div><p className="auth-note">{item.matchingGenres} matching genres</p></li>)}</ul></>}
    </section></>}
    {removing && <ActionDialog title="Remove connection?" busy={action.pending} onClose={() => setRemoving(null)}><p>Remove your connection with {removing.name}?</p><div className="auth-actions"><button className="auth-secondary" disabled={action.disabled} onClick={() => setRemoving(null)}>Cancel</button><button className="danger-action" disabled={action.disabled} onClick={() => void action.run(() => removeFriend(userId, removing.id), "Connection removed.").then(ok => { if(ok) setRemoving(null); })}>Remove connection</button></div>{action.error && <p role="alert" className="auth-error">{action.error}</p>}</ActionDialog>}
  </main>;
}
