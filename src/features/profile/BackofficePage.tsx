import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, NavLink, Route, Routes, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { json, LibraryError, privateRead, privateWrite } from "../library/libraryApi";
import { ActionDialog } from "../../components/ui/ActionDialog";
import { ProfileAvatar } from "./ProfileAvatar";
import { avatarPreset } from "./avatarPresets";
import { editionArtworkQuery } from "../catalogue/services/editionArtwork";
import { AlbumArtwork } from "../catalogue/components/AlbumArtwork";
import "./backoffice.css";

const api = "/api/v1/admin";
const navigation = [["", "Overview"], ["users", "Users"], ["badges", "Badges"], ["catalogue", "Catalogue"], ["moderation", "Moderation"], ["operations", "Operations"], ["activity", "Activity"]];
type Badge = { badge: string; serial: number | null };
type Account = { id: number; name: string; username: string | null; avatar_preset: unknown; created_at: string; suspended_at: string | null; demo: boolean; visible: boolean; badges: Badge[] };
type AccountDetail = Account & { bio: string | null; suspension_reason: string | null; counts: Record<string, number> };
type Page<T> = { data: T[]; current_page: number; last_page: number; total: number };
type Audit = { id: number; admin: string | null; action: string; target: string; target_url: string | null; reason: string | null; created_at: string };
type CatalogueRecord = { id: number; musicbrainz_id: string; title: string; date?: string; last_synced_at: string | null; album?: string; album_mbid?: string; formats?: string };
type Comment = { id: number; body: string; author: string; author_id: number; created_at: string; profile: string | null; username: string | null; album: string | null; musicbrainz_id: string | null };
type Imports = { queued: number; worker_checked_at: string | null; imports: Page<{ id: number; user_id: number; name: string; status: string; position: number; size: number; imported: number; skipped: number; rejected: number; finished_at: string | null; failure: string | null }> };
const badgeLabels: Record<string, string> = { first_pressing: "First Pressing", owner: "Owner", inner_sleeve: "Inner Sleeve" };
const day = (date: string | null) => date?.slice(0, 10) ?? "—";
const time = (date: string | null) => date ? new Date(date).toLocaleString() : "—";

function useAdminQuery<T>(path: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["admin", user?.id, path],
    queryFn: ({ signal }) => privateRead(user!.id, api + path, signal) as Promise<T>,
    enabled: !!user, retry: false, gcTime: 0,
  });
}

function useAdminWrite() {
  const { user } = useAuth();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ path, method, body }: { path: string; method: "PUT" | "POST" | "DELETE"; body?: unknown }) => {
      const response = await privateWrite(user!.id, api + path, method, body);
      return response.status === 204 ? { message: "Badge updated." } : await json(response) as { message: string };
    },
    onSuccess: () => { void client.invalidateQueries({ queryKey: ["admin", user?.id] }); },
  });
}

function Result<T>({ query, children }: { query: ReturnType<typeof useAdminQuery<T>>; children: (data: T) => ReactNode }) {
  if (query.error instanceof LibraryError && query.error.status === 403) return <p role="alert">Administrator access required.</p>;
  if (query.isError) return <p role="alert">{query.error.message} <button type="button" className="text-action" onClick={() => void query.refetch()}>Retry</button></p>;
  return query.isPending ? <p role="status">Loading…</p> : <>{children(query.data)}</>;
}

function Title({ title, children }: { title: string; children?: ReactNode }) {
  return <header className="admin-title"><h1>{title}</h1>{children}</header>;
}

type Filter = { name: string; label: string; options: [string, string][] };
function Filters({ filters = [], label = "Search" }: { filters?: Filter[]; label?: string }) {
  const [params, setParams] = useSearchParams();
  return <form className="admin-filters" key={params.toString()} onSubmit={event => {
    event.preventDefault();
    const next = new URLSearchParams(params);
    for (const [key, value] of new FormData(event.currentTarget)) {
      const field = String(value).trim();
      if (field) next.set(key, field); else next.delete(key);
    }
    next.delete("page");
    setParams(next);
  }}>
    <label>{label}<input type="search" name="q" maxLength={100} defaultValue={params.get("q") ?? ""} /></label>
    {filters.map(filter => <label key={filter.name}>{filter.label}<select name={filter.name} defaultValue={params.get(filter.name) ?? ""}>{filter.options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>)}
    <button className="auth-secondary">Search</button>
    {params.size > 0 && <button className="text-action" type="button" onClick={() => setParams({})}>Reset</button>}
  </form>;
}

function Paged<T>({ page }: { page: Page<T> }) {
  const [params, setParams] = useSearchParams();
  const navigate = (number: number) => {
    const next = new URLSearchParams(params);
    if (number === 1) next.delete("page"); else next.set("page", String(number));
    setParams(next);
  };
  return <nav className="admin-pagination" aria-label="Results pages">
    <span>{page.total} results</span>
    <button className="auth-secondary" disabled={page.current_page <= 1} onClick={() => navigate(page.current_page - 1)}>Previous</button>
    <span>{page.current_page} / {page.last_page}</span>
    <button className="auth-secondary" disabled={page.current_page >= page.last_page} onClick={() => navigate(page.current_page + 1)}>Next</button>
  </nav>;
}

function Table({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return rows.length === 0 ? <p className="admin-empty" role="status">No results found.</p> : <table className="admin-table">
    <thead><tr>{headers.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
    <tbody>{rows.map(([key, ...cells]) => <tr key={String(key)}>{cells.map((cell, index) => <td key={headers[index]} data-label={headers[index]}>{cell}</td>)}</tr>)}</tbody>
  </table>;
}

function Identity({ account, badgeTab = false }: { account: Account; badgeTab?: boolean }) {
  return <Link className="admin-identity" to={`/admin/users/${account.id}${badgeTab ? "?tab=badges" : ""}`}>
    <ProfileAvatar className="social-avatar" name={account.name} preset={avatarPreset(account.avatar_preset)} />
    <span><strong>{account.name}</strong>{account.username && <small>@{account.username}</small>}</span>
  </Link>;
}

function Badges({ badges }: { badges: Badge[] }) {
  return badges.length ? <span className="admin-badges">{badges.map(badge => <span key={badge.badge}>{badgeLabels[badge.badge]}{badge.serial !== null && ` #${badge.serial}`}</span>)}</span> : <>—</>;
}

function Users({ badges = false }: { badges?: boolean }) {
  const [params] = useSearchParams();
  const query = useAdminQuery<Page<Account>>("/users?" + params);
  const filters: Filter[] = [
    { name: "filter", label: "Accounts", options: [["", "All accounts"], ["demo", "Demo accounts"], ["suspended", "Suspended"], ["public", "Public profiles"], ["private", "Private profiles"]] },
    { name: "sort", label: "Sort by", options: [["", "Newest first"], ["oldest", "Oldest first"], ["name", "Name"]] },
  ];
  if (badges) filters.push({ name: "badge", label: "Badge", options: [["", "All accounts"], ...Object.entries(badgeLabels)] });
  return <>
    <Title title={badges ? "Badges" : "Users"} />
    {badges && <dl className="admin-definitions"><dt>First Pressing</dt><dd>First 100 eligible accounts, excluding demo accounts. Serial numbers are permanent.</dd><dt>Owner</dt><dd>Profile badge for the founder. Administrator access is configured separately.</dd><dt>Inner Sleeve</dt><dd>Manually managed from the Badges tab on an account.</dd></dl>}
    <Filters label="Find by name or @username" filters={filters} />
    <Result query={query}>{page => <>
      <Table headers={["Account", "Badges", "Profile", "Joined", "Status"]} rows={page.data.map(account => [
        account.id, <Identity account={account} badgeTab={badges} />, <Badges badges={account.badges} />, account.visible ? "Public" : "Private", day(account.created_at),
        [account.demo ? "Demo" : null, account.suspended_at ? "Suspended" : "Active"].filter(Boolean).join(" · "),
      ])} />
      <Paged page={page} />
    </>}</Result>
  </>;
}

function Feedback({ action }: { action: ReturnType<typeof useAdminWrite> }) {
  return <>{action.isError && <p role="alert" className="auth-error">{action.error.message}</p>}
    {action.data && <p role="status">{action.data.message}</p>}</>;
}

function AccountPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const query = useAdminQuery<AccountDetail>("/users/" + id);
  const action = useAdminWrite();
  const [confirm, setConfirm] = useState(false);
  const tab = params.get("tab") ?? "overview";
  const { user } = useAuth();
  return <Result query={query}>{account => {
    const path = "/users/" + account.id;
    const inner = account.badges.some(badge => badge.badge === "inner_sleeve");
    const suspended = account.suspended_at !== null;
    return <>
      <Title title={account.name}><p>{account.username ? "@" + account.username + " · " : ""}#{account.id} · Joined {day(account.created_at)} · {suspended ? "Suspended" : "Active"}{account.demo && " · Demo account"}</p></Title>
      <div className="admin-account-header"><ProfileAvatar className="social-avatar" name={account.name} preset={avatarPreset(account.avatar_preset)} />
        <span>{account.visible ? "Public profile" : "Private profile"} · <Link to={(account.username ? "/user/" + encodeURIComponent(account.username) : "/profiles/" + account.id) + "?preview=1"}>Open visitor profile</Link></span></div>
      <nav className="admin-tabs" aria-label="Account management">{["overview", "profile", "badges", "activity", "moderation"].map(name => <button key={name} type="button" aria-pressed={tab === name} className="auth-secondary" onClick={() => { action.reset(); setParams({ tab: name }, { replace: true }); }}>{name[0].toUpperCase()+name.slice(1)}</button>)}</nav>
      <Feedback action={action} />
      {tab === "overview" && <dl className="admin-counts">{Object.entries({
        copies: "Physical copies", distinct_albums: "Distinct collected albums", ratings: "Ratings", lists: "Lists", favourites: "Favourites",
        friends: "Accepted friends", listens: "Album listens", scrobbles: "Track scrobbles", comments: "Comments", sent: "Recommendations sent", received: "Recommendations received",
      }).map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{account.counts[key]}</dd></div>)}</dl>}
      {tab === "profile" && <form className="admin-edit" key={JSON.stringify([account.name, account.avatar_preset, account.bio])} onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        action.mutate({ path: path + "/profile", method: "PUT", body: { name: data.get("name"), avatar: data.get("avatar") || null, bio: data.get("bio") || null } });
      }}>
        <label>Display name<input name="name" defaultValue={account.name} maxLength={255} required /></label>
        <label>Avatar<select name="avatar" defaultValue={avatarPreset(account.avatar_preset) ?? ""}><option value="">Initials</option>{["vinyl", "cassette", "headphones", "waveform", "disc", "equalizer"].map(value => <option key={value}>{value}</option>)}</select></label>
        <label>Bio<textarea name="bio" defaultValue={account.bio ?? ""} maxLength={120} rows={3} /></label>
        <button className="auth-submit" disabled={action.isPending}>Save profile</button>
      </form>}
      {tab === "badges" && <section className="admin-edit"><h2>Account badges</h2><Badges badges={account.badges} />
        <button className="auth-secondary" disabled={action.isPending} onClick={() => action.mutate({ path: path + "/inner-sleeve", method: "PUT", body: { enabled: !inner } })}>{inner ? "Remove Inner Sleeve" : "Grant Inner Sleeve"}</button></section>}
      {tab === "activity" && <ActivityTable path={"/activity?user=" + account.id} />}
      {tab === "moderation" && <section className="admin-edit"><h2>Account moderation</h2>
        <Link to={`/admin/moderation?author=${account.id}`}>Find this user's comments</Link>
        {suspended && <p>Suspended {time(account.suspended_at)} · {account.suspension_reason}</p>}
        {user?.id !== account.id && <button className={suspended ? "auth-secondary" : "danger-action"} onClick={() => { action.reset(); setConfirm(true); }}>{suspended ? "Reactivate account" : "Suspend account"}</button>}
      </section>}
      {confirm && <Confirm title={suspended ? "Reactivate account" : "Suspend account"} description={suspended ? "This account will be able to sign in again." : "This account will lose access to authenticated features. Active database sessions will be revoked."} action={action} close={() => setConfirm(false)} submit={reason => action.mutate({ path: path + "/suspension", method: "PUT", body: { suspended: !suspended, reason } }, { onSuccess: () => setConfirm(false) })} />}
    </>;
  }}</Result>;
}

function Confirm({ title, description, action, close, submit }: { title: string; description: string; action: ReturnType<typeof useAdminWrite>; close: () => void; submit: (reason: string) => void }) {
  return <ActionDialog title={title} onClose={close} busy={action.isPending}>
    <p>{description}</p>
    <form className="admin-edit" onSubmit={event => { event.preventDefault(); submit(String(new FormData(event.currentTarget).get("reason"))); }}>
      <label>Reason<textarea name="reason" maxLength={500} required rows={3} /></label>
      <button className="danger-action" disabled={action.isPending}>Confirm</button>
    </form>
    <Feedback action={action} />
  </ActionDialog>;
}

function Overview() {
  const query = useAdminQuery<{ users: number; badges: number; albums: number; comments: number; failed_imports: number; recent: Account[]; activity: Audit[] }>("/overview");
  return <><Title title="Overview" /><Result query={query}>{data => <>
    <div className="admin-metrics">{[
      ["Accounts", data.users, "users"], ["Badge holders’ awards", data.badges, "badges"], ["Albums", data.albums, "catalogue"],
      ["Comments", data.comments, "moderation"], ["Failed imports", data.failed_imports, "operations?status=failed"],
    ].map(([label, count, url]) => <Link key={url} to={"/admin/" + url}><strong>{count}</strong><span>{label}</span></Link>)}</div>
    <div className="admin-overview"><section><h2>Recent accounts</h2><ul>{data.recent.map(account => <li key={account.id}><Identity account={account} /><small>{day(account.created_at)}</small></li>)}</ul></section>
      <section><h2>Recent administrative activity</h2>{data.activity.length ? <ul>{data.activity.map((item, index) => <li key={index}><Link to={item.target_url ?? "/admin/activity"}>{item.action} · {item.target}</Link><small>{day(item.created_at)}</small></li>)}</ul> : <p>No activity recorded yet.</p>}<Link to="/admin/activity">View Activity</Link></section></div>
  </>}</Result></>;
}

function Catalogue() {
  const [params] = useSearchParams();
  const kind = params.get("kind") ?? "albums";
  const query = useAdminQuery<Page<CatalogueRecord>>("/catalogue?" + params);
  return <><Title title="Catalogue" /><Filters label="Find a title, artist or MBID" filters={[{ name: "kind", label: "Type", options: [["albums", "Albums"], ["artists", "Artists"], ["editions", "Editions"]] }]} />
    <Result query={query}>{page => <><Table headers={["Record", "MBID", "Format", "Year"]} rows={page.data.map(record => [
      record.id, <Link className="admin-identity" to={`/admin/catalogue/${kind}/${record.musicbrainz_id}`}>
        {kind !== "artists" && <span className="admin-cover"><AlbumArtwork album={{ id: record.album_mbid ?? record.musicbrainz_id, title: record.title, artist: "", catalogue: "", year: null }} editionId={record.album_mbid ? record.musicbrainz_id : undefined} /></span>}
        <span><strong>{record.title}</strong>{record.album && <small>{record.album}</small>}</span>
      </Link>, <code>{record.musicbrainz_id}</code>, record.formats ?? "—", record.date?.slice(0, 4) ?? "—",
    ])} /><Paged page={page} /></>}</Result>
  </>;
}

function CatalogueItem() {
  const { kind, mbid } = useParams();
  const path = `/catalogue/${kind}/${mbid}`;
  const query = useAdminQuery<CatalogueRecord>(path);
  const artwork = useQuery({ ...editionArtworkQuery(mbid ?? ""), enabled: kind === "editions" && query.isSuccess, retry: false });
  const action = useAdminWrite();
  return <Result query={query}>{record => <>
    <Title title={record.title}><p>{kind === "editions" ? "Edition" : kind === "artists" ? "Artist" : "Album"} · MusicBrainz</p></Title>
    <dl className="admin-definitions">
      <dt>MusicBrainz ID</dt><dd><code>{record.musicbrainz_id}</code></dd>
      {record.album && <><dt>Album</dt><dd><Link to={`/admin/catalogue/albums/${record.album_mbid}`}>{record.album}</Link></dd></>}
      {kind !== "artists" && <><dt>Format</dt><dd>{record.formats ?? "—"}</dd><dt>Release date</dt><dd>{record.date ?? "—"}</dd></>}
      {kind === "editions" && <><dt>Edition artwork</dt><dd>{artwork.isPending ? "Checking Cover Art Archive?" : artwork.isError ? "Scan status unavailable" : artwork.data.front ? "Front scan available" : "No approved front scan"}</dd></>}
      <dt>Last synchronised</dt><dd>{time(record.last_synced_at)}</dd>
    </dl>
    {kind !== "artists" && <div className="admin-record-cover"><AlbumArtwork album={{ id: record.album_mbid ?? record.musicbrainz_id, title: record.title, artist: "", catalogue: "", year: null }} editionId={kind === "editions" ? record.musicbrainz_id : undefined} /></div>}
    <div className="admin-tabs"><Link to={kind === "artists" ? `/artists/${mbid}` : `/albums/${record.album_mbid ?? mbid}${kind === "editions" ? "?edition=" + mbid : ""}`}>Open public record</Link>
      <button className="auth-secondary" disabled={action.isPending} onClick={() => action.mutate({ path: path + "/refresh", method: "POST" })}>{action.isPending ? "Refreshing…" : "Refresh from MusicBrainz"}</button></div>
    <Feedback action={action} />
  </>}</Result>;
}

function Moderation() {
  const [params] = useSearchParams();
  const query = useAdminQuery<Page<Comment>>("/moderation?" + params);
  const action = useAdminWrite();
  const [target, setTarget] = useState<Comment>();
  return <><Title title="Moderation" />
    {params.has("author") && <p>Showing comments by account #{params.get("author")}.</p>}
    <Filters label="Find comments, authors or records" filters={[{ name: "kind", label: "Context", options: [["", "All comments"], ["albums", "Albums"], ["profiles", "Profiles"]] }]} />
    <Feedback action={action} />
    <Result query={query}>{page => <><Table headers={["Comment", "Author", "Context", "Posted", "Action"]} rows={page.data.map(comment => [
      comment.id, <span className="admin-comment">{comment.body}</span>, <Link to={"/admin/users/" + comment.author_id}>{comment.author}</Link>,
      comment.album ? <Link to={"/albums/" + comment.musicbrainz_id}>{comment.album}</Link>
        : comment.username ? <Link to={"/user/" + encodeURIComponent(comment.username)}>{comment.profile}</Link> : comment.profile,
      day(comment.created_at), <button className="auth-secondary" onClick={() => { action.reset(); setTarget(comment); }}>Moderate</button>,
    ])} /><Paged page={page} /></>}</Result>
    {target && <Confirm title="Remove comment" description="This permanently removes the comment from the profile or album. The audit log records the reason." action={action}
      close={() => setTarget(undefined)} submit={reason => action.mutate({ path: "/moderation/" + target.id, method: "DELETE", body: { reason } }, { onSuccess: () => setTarget(undefined) })} />}
  </>;
}

function Operations() {
  const [params] = useSearchParams();
  const query = useAdminQuery<Imports>("/operations?" + params);
  const action = useAdminWrite();
  return <><Title title="Operations" />
    <Filters label="Find imports by account" filters={[{ name: "status", label: "Status", options: [["", "All imports"], ["queued", "Queued"], ["processing", "Processing"], ["completed", "Completed"], ["failed", "Failed"]] }]} />
    <Result query={query}>{data => <>
      <p className="admin-note">{data.queued === 0 ? "Catalogue queue is empty." : `${data.queued} jobs in the catalogue queue.`} {data.worker_checked_at ? "Last worker probe completed " + time(data.worker_checked_at) + "." : "Worker health is unverified."}</p>
      <div className="admin-tabs"><button type="button" className="auth-secondary" disabled={action.isPending} onClick={() => action.mutate({ path: "/operations/probe", method: "POST" })}>Verify worker</button><button type="button" className="auth-secondary" disabled={query.isFetching} onClick={() => void query.refetch()}>Refresh status</button></div>
      <Feedback action={action} />
      <Table headers={["Import", "Account", "Status", "Progress", "Imported", "Duplicates", "Rejected", "Finished"]} rows={data.imports.data.map(row => [
        row.id, "#" + row.id, <Link to={"/admin/users/" + row.user_id}>{row.name}</Link>, <span>{row.status}{row.failure && <small>{row.failure}</small>}</span>,
        row.size ? Math.min(100, Math.floor(row.position * 100 / row.size)) + "%" : "—", row.imported, row.skipped, row.rejected, time(row.finished_at),
      ])} /><Paged page={data.imports} />
    </>}</Result>
  </>;
}

function ActivityTable({ path, pagination = false }: { path: string; pagination?: boolean }) {
  const query = useAdminQuery<Page<Audit>>(path);
  return <Result query={query}>{page => <><Table headers={["Action", "Target", "Administrator", "Date", "Reason"]} rows={page.data.map(event => [
    event.id, event.action, event.target_url ? <Link to={event.target_url}>{event.target}</Link> : event.target,
    event.admin ?? "Deleted account", time(event.created_at), event.reason ?? "—",
  ])} />{pagination && <Paged page={page} />}</>}</Result>;
}

function Activity() {
  const [params] = useSearchParams();
  return <><Title title="Activity" /><Filters label="Find an action, target or administrator" /><ActivityTable path={"/activity?" + params} pagination /></>;
}

export function BackofficePage() {
  return <main className="admin-shell">
    <aside className="admin-sidebar"><Link className="admin-brand" to="/admin">Backoffice</Link>
      <nav aria-label="Backoffice sections">{navigation.map(([path, label]) => <NavLink key={label} end={!path} to={path ? "/admin/" + path : "/admin"}>{label}</NavLink>)}</nav>
    </aside>
    <div className="admin-content"><Routes>
      <Route index element={<Overview />} /><Route path="users" element={<Users />} /><Route path="users/:id" element={<AccountPage />} />
      <Route path="badges" element={<Users badges />} /><Route path="catalogue" element={<Catalogue />} /><Route path="catalogue/:kind/:mbid" element={<CatalogueItem />} />
      <Route path="moderation" element={<Moderation />} /><Route path="operations" element={<Operations />} /><Route path="activity" element={<Activity />} />
      <Route path="*" element={<Title title="Tool not found"><Link to="/admin">Back to overview</Link></Title>} />
    </Routes></div>
  </main>;
}
