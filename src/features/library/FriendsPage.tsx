import { useEffect, useState, type FormEvent } from "react";
import { ActionDialog } from "../../components/ui/ActionDialog";
import { useFeedback } from "../../components/ui/Feedback";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import { RecommendedListen, usePrivateAction } from "./LibraryActions";
import { ProfileAvatar } from "../profile/ProfileAvatar";
import { ownUsername, claimUsername, lookupFriend, addFriendByUsername, markSocialSeen, getFriendCode, friends, recommendations, rotateFriendCode, inviteFriend, acceptFriend, removeFriend, sendRecommendation, respondRecommendation, suggestions } from "./socialApi";
import { isMusicBrainzId } from "../../utils/musicbrainzId";
import { isSessionError } from "./libraryApi";
import { AlbumArtwork } from "../catalogue/components/AlbumArtwork";
import type { Album } from "../../types/album";
import type { Recommendation } from "./socialApi";
import { recommendationActions, recommendationSections } from "./recommendationPresentation";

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
  const queryClient = useQueryClient();
  const [lookup, setLookup] = useState<string>();
  const [dismissing, setDismissing] = useState<Recommendation | null>(null);
  const [draftMessage, setDraftMessage] = useState("");
  const [removing, setRemoving] = useState<{id: number; name: string} | null>(null);
  const [params, setParams] = useSearchParams();
  const mbid = params.get("album") ?? "";
  const selecting = isMusicBrainzId(mbid);
  const selectedAlbum = selecting ? queryClient.getQueryData<{ album: Album }>(["catalogue", "album", mbid])?.album : undefined;
  const [friendOffset, setFriendOffset] = useState(0);
  const [recOffset, setRecOffset] = useState(0);
  const [direction, setDirection] = useState<"incoming" | "outgoing">("incoming");
  const code = useQuery({ queryKey: ["library", userId, "social", "code"], queryFn: ({ signal }) => getFriendCode(userId, signal), enabled: !auth.busy, retry: false, gcTime: 0 });
  const people = useQuery({ queryKey: ["library", userId, "social", "friends", friendOffset], queryFn: ({ signal }) => friends(userId, friendOffset, signal), enabled: !auth.busy, retry: false, gcTime: 0 });
  const recs = useQuery({ queryKey: ["library", userId, "social", "recommendations", direction, recOffset], queryFn: ({ signal }) => recommendations(userId, direction, recOffset, signal), enabled: !auth.busy, retry: false, gcTime: 0 });
  const suggested = useQuery({ queryKey: ["library", userId, "social", "suggestions"], queryFn: ({ signal }) => suggestions(userId, signal), enabled: !auth.busy, retry: false, gcTime: 0 });
  const handle = useQuery({ queryKey: ["library", userId, "social", "username"], queryFn: ({ signal }) => ownUsername(userId, signal), enabled: !auth.busy });
  const result = useQuery({ queryKey: ["library", userId, "social", "lookup", lookup], queryFn: ({ signal }) => lookupFriend(userId, lookup!, signal), enabled: !auth.busy && !!lookup, retry: false });

  useEffect(() => {
    if (auth.busy) return;
    const friends = people.data?.items.filter(item => item.status === "incoming" && !item.seen).map(item => item.id);
    const recommendations = direction === "incoming" ? recs.data?.items.filter(item => !item.seen).map(item => item.id) : [];
    const writes: Promise<boolean>[] = [];
    if (friends?.length) writes.push(markSocialSeen(userId, "friends", friends));
    if (recommendations?.length) writes.push(markSocialSeen(userId, "recommendations", recommendations));
    if (writes.length) void Promise.allSettled(writes).then(() => queryClient.invalidateQueries({ queryKey: ["library", userId, "social", "unread"] }));
  }, [auth.busy, direction, people.data, recs.data, queryClient, userId]);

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
    void action.run(() => sendRecommendation(userId, Number(input.get("friend")), mbid, String(input.get("message") ?? "")), "Recommendation sent or already exists.").then(ok => { if(ok) { setParams({}); setDraftMessage(""); setRecOffset(0); setDirection("outgoing"); } });
  }
  return <main className="shell social-page">
    <header className="social-heading"><p className="eyebrow">LISTENING CIRCLE / FRIENDS</p><h1>Passed hand to hand.</h1><p className="intro-copy">Recommendations from people whose taste you trust.</p></header>
    {action.message && <p role="status" className="social-feedback">{action.message}</p>}{action.error && <p role="alert" className="auth-error">{action.error}</p>}
    {auth.busy ? <p role="status">Checking account…</p> : <>
    {selecting && <section className="handoff-composer" aria-labelledby="handoff-title">
      <div className="handoff-record">
        {selectedAlbum && <Link to={`/albums/${mbid}`} className="library-artwork"><AlbumArtwork album={selectedAlbum}/></Link>}
        <div><p className="eyebrow">A RECORD FOR SOMEONE</p><h2 id="handoff-title">{selectedAlbum?.title ?? "Pass a record on."}</h2>
          {selectedAlbum && <p>{selectedAlbum.artist}</p>}<Link className="text-action" to={`/albums/${mbid}`}>View selected record →</Link></div>
      </div>
      <div>{people.isPending ? <p role="status">Loading connections…</p> : people.isError ? errorBlock(people.error, () => void people.refetch()) : <form key={mbid} className="archive-controls handoff-form" onSubmit={recommend}>
        <fieldset disabled={action.disabled || !people.data.items.some(friend => friend.status === "accepted")}>
          <label>Pass it to<select name="friend" key={friendOffset} required defaultValue=""><option value="" disabled>Choose a friend</option>{people.data.items.filter(friend => friend.status === "accepted").map(friend => <option key={friend.id} value={friend.id}>{friend.name}</option>)}</select></label>
          <label>Why this record? <textarea name="message" placeholder="Something about this made me think of you…" maxLength={500} rows={3} value={draftMessage} onChange={event => setDraftMessage(event.currentTarget.value)}/><span className="handoff-count">{draftMessage.length}/500 · optional</span></label>
          <button className="auth-submit" type="submit">{action.pending ? "Sending…" : "Pass this record on →"}</button>
        </fieldset>
        {!people.data.items.some(friend => friend.status === "accepted") && <p className="auth-note">No accepted friends on this page. Browse your connections or invite someone below.</p>}
      </form>}
      <button type="button" className="text-action" disabled={action.disabled} onClick={() => { setParams({}); setDraftMessage(""); }}>Cancel recommendation</button></div>
    </section>}
    <div className="social-grid"><section className="social-panel social-inbox"><h2>Recommendations</h2><div className="library-tabs">{(["incoming", "outgoing"] as const).map(value => <button key={value} aria-pressed={direction === value} onClick={() => { setDirection(value); setRecOffset(0); }}>{value === "incoming" ? "Received" : "Sent"}</button>)}</div>
      {recs.isPending ? <p role="status">Loading…</p> : recs.isError ? errorBlock(recs.error, () => void recs.refetch()) : <>
      {!recs.data.items.length && <div className="social-empty"><p>{direction === "incoming" ? "Nothing passed your way yet." : "Nothing sent yet."}</p><p className="auth-note">{direction === "incoming" ? "Connect with a friend to exchange records." : "Find a record and recommend it to someone in your circle."}</p>{direction === "outgoing" && <Link className="text-action" to="/">Find a record →</Link>}</div>}
      {(() => {
        const renderRecord = (rec: Recommendation) => {
          const available = recommendationActions(rec.status);
          return <li key={rec.id} className="recommendation-row handoff-row">
            <Link to={`/albums/${rec.album.id}`} className="library-artwork"><AlbumArtwork album={rec.album} editionId={rec.editionId}/></Link>
            <div className="recommendation-copy"><p className="recommendation-byline"><span className="handoff-person"><ProfileAvatar className="social-avatar" name={direction === "incoming" ? rec.sender : rec.recipient} preset={direction === "incoming" ? rec.senderAvatar : rec.recipientAvatar} />{direction === "incoming" ? "From" : "To"} <strong>{direction === "incoming" ? rec.sender : rec.recipient}</strong></span><span>{rec.status === "pending" ? (direction === "incoming" ? "Pending" : "Sent") : rec.status === "saved" ? "Saved" : rec.status === "listened" ? "Listened" : "Dismissed"}</span></p>
              <h3><Link to={`/albums/${rec.album.id}`}>{rec.album.title}</Link></h3><p className="recommendation-artist">{rec.album.artist}{rec.album.year ? ` · ${rec.album.year}` : ""}</p>
              {rec.message && <blockquote className="handoff-note">{rec.message}</blockquote>}</div>
            {direction === "incoming" && available.listen && <div className="auth-actions handoff-actions">
              <RecommendedListen userId={userId} recommendationId={rec.id} sharedAction={action} label={rec.status === "listened" ? "Log another listen" : "Log a listen"}/>
              {available.save && <button className="auth-secondary" disabled={action.disabled} onClick={() => void action.run(() => respondRecommendation(userId, rec.id, "save"), "Saved to listening queue.")}>{rec.status === "saved" ? "Save again" : "Save to queue"}</button>}
              {available.dismiss && <button className="text-action" disabled={action.disabled} onClick={() => setDismissing(rec)}>Dismiss</button>}
            </div>}
          </li>;
        };
        return direction === "incoming" ? recommendationSections(recs.data.items).map(section => <section className="handoff-section" key={section.status}><header><h3>{section.label}</h3><span>{section.items.length} on this page</span></header><p className="auth-note">{section.description}</p><ul className="social-list">{section.items.map(renderRecord)}</ul></section>) : <ul className="social-list">{recs.data.items.map(renderRecord)}</ul>;
      })()}
      <Pager offset={recOffset} next={recs.data.nextOffset} change={setRecOffset}/></>}
    </section>

    <aside className="social-circle">
    <section className="social-panel"><h2>Your connections</h2>
      {people.isPending ? <p role="status">Loading…</p> : people.isError ? errorBlock(people.error, () => void people.refetch()) : <>
      {!people.data.items.length && <p className="auth-note">No connections on this page.</p>}
      <ul className="social-list">{people.data.items.map(friend => <li key={friend.id}><div><ProfileAvatar className="social-avatar" name={friend.name} preset={friend.avatar} /><strong>{friend.publicProfileId ? <Link to={`/profiles/${friend.publicProfileId}`}>{friend.name}</Link> : friend.name}</strong><p className="auth-note">{friend.status === "incoming" ? "Request received" : friend.status === "outgoing" ? "Request sent" : "Connected"}</p></div><div className="auth-actions">{friend.status === "incoming" && <button className="auth-secondary" disabled={action.disabled} onClick={() => void action.run(() => acceptFriend(userId, friend.id), "Friend request accepted.")}>Accept</button>}<button className="auth-secondary" disabled={action.disabled} onClick={() => { setRemoving({ id: friend.id, name: friend.name }); }}>{friend.status === "incoming" ? "Decline" : friend.status === "outgoing" ? "Cancel request" : "Remove friend"}</button></div></li>)}</ul>
      <Pager offset={friendOffset} next={people.data.nextOffset} change={setFriendOffset}/></>}
    </section>
    <details className="social-panel invite-panel"><summary>Add friend <span aria-hidden="true">+</span></summary>
      {handle.isError && errorBlock(handle.error, () => void handle.refetch())}
      {handle.isSuccess && (handle.data ? <p>Your username: <strong>@{handle.data}</strong></p> : <form className="archive-controls" onSubmit={event => {
        event.preventDefault();
        const value = String(new FormData(event.currentTarget).get("username")).trim();
        void action.run(() => claimUsername(userId, value), "Username set.");
      }}><label>Choose your permanent username<input name="username" required pattern="@?[A-Za-z0-9_]{3,30}" maxLength={31} /></label><button className="auth-secondary" disabled={action.disabled}>Set username</button></form>)}
      <form className="archive-controls" onSubmit={event => {
        event.preventDefault();
        const value = String(new FormData(event.currentTarget).get("username")).trim();
        if (value === lookup) void result.refetch(); else setLookup(value);
      }}><label>Find by exact @username<input name="username" required pattern="@?[A-Za-z0-9_]{3,30}" maxLength={31} autoComplete="off" /></label><button className="auth-secondary" disabled={action.disabled}>Find account</button></form>
      {lookup && result.isPending && <p role="status">Looking up account...</p>}
      {result.isError && errorBlock(result.error, () => void result.refetch())}
      {result.data && <div><ProfileAvatar className="social-avatar" name={result.data.name} preset={result.data.avatar} /> <strong>{result.data.name}</strong> @{result.data.username} <button type="button" className="auth-secondary" disabled={action.disabled} onClick={() => {
        const username = result.data.username;
        void action.run(() => addFriendByUsername(userId, username), "Friend request sent or already exists.").then(ok => { if (ok) { setLookup(undefined); setFriendOffset(0); } });
      }}>Send friend request</button></div>}
      <details><summary>Use an invite code</summary><p className="auth-note">Share only with people you want to connect with. Generating a new code invalidates the previous one.</p>
      {code.isPending ? <p role="status">Loading…</p> : code.isError ? errorBlock(code.error, () => void code.refetch()) : <>{code.data && <div className="archive-controls"><label>Your code<input readOnly value={code.data} onFocus={event => event.currentTarget.select()} /></label><button className="auth-secondary" type="button" onClick={() => void copyCode()}>Copy code</button></div>}<button className="auth-secondary" disabled={action.disabled} onClick={() => void action.run(() => rotateFriendCode(userId), "Invite code generated.")}>{code.data ? "Generate new code" : "Generate invite code"}</button></>}
      <form className="archive-controls" onSubmit={invite}><fieldset disabled={action.disabled}><label>Friend's invite code<input name="code" required maxLength={36} autoComplete="off" /></label><button className="auth-submit" type="submit">Send friend request</button></fieldset></form>
      </details>
    </details>
    </aside>
    </div><section className="social-panel"><h2>Explore similar albums</h2><p className="auth-note">Local catalogue matches based on genres of albums you rated 8/10 or higher.</p>
      {suggested.isPending ? <p role="status">Loading…</p> : suggested.isError ? errorBlock(suggested.error, () => void suggested.refetch()) : <>{!suggested.data.length && <p className="auth-note">No matches yet. Rate albums and explore more of the catalogue.</p>}<ul className="social-list">{suggested.data.map(item => <li key={item.album.id}><Link to={`/albums/${item.album.id}`} className="library-artwork"><AlbumArtwork album={item.album} /></Link><div><strong><Link to={`/albums/${item.album.id}`}>{item.album.title}</Link></strong><p>{item.album.artist}</p></div><p className="auth-note">{item.matchingGenres} matching genres</p></li>)}</ul></>}
    </section></>}
    {dismissing && <ActionDialog title="Dismiss this recommendation?" busy={action.pending} onClose={() => setDismissing(null)}><p>Dismiss {dismissing.album.title} from {dismissing.sender}? This cannot be undone.</p><div className="auth-actions"><button className="auth-secondary" disabled={action.disabled} onClick={() => setDismissing(null)}>Keep record</button><button className="danger-action" disabled={action.disabled} onClick={() => void action.run(() => respondRecommendation(userId, dismissing.id, "dismiss"), "Recommendation dismissed.").then(ok => { if (ok) setDismissing(null); })}>Dismiss recommendation</button></div>{action.error && <p role="alert" className="auth-error">{action.error}</p>}</ActionDialog>}
    {removing && <ActionDialog title="Remove connection?" busy={action.pending} onClose={() => setRemoving(null)}><p>Remove your connection with {removing.name}?</p><div className="auth-actions"><button className="auth-secondary" disabled={action.disabled} onClick={() => setRemoving(null)}>Cancel</button><button className="danger-action" disabled={action.disabled} onClick={() => void action.run(() => removeFriend(userId, removing.id), "Connection removed.").then(ok => { if(ok) setRemoving(null); })}>Remove connection</button></div>{action.error && <p role="alert" className="auth-error">{action.error}</p>}</ActionDialog>}
  </main>;
}
