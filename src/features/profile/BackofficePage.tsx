import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import { json, LibraryError, privateWrite, request } from "../library/libraryApi";

type Account = { id: number; name: string; username: string | null; created_at: string; inner_sleeve: boolean };
type Accounts = { data: Account[]; current_page: number; last_page: number; total: number };

export function BackofficePage() {
  const { user } = useAuth();
  const client = useQueryClient();
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const accounts = useQuery({
    queryKey: ["admin-users", user?.id, search, page],
    enabled: !!user,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ q: search, page: String(page) });
      return await json(await request("/api/v1/admin/users?" + params, {
        signal, headers: { "X-Rotation-Account": String(user!.id) },
      })) as Accounts;
    },
  });
  const badge = useMutation({
    mutationFn: (account: Account) => privateWrite(user!.id, "/api/v1/admin/users/" + account.id + "/inner-sleeve", "PUT", { enabled: !account.inner_sleeve }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ["admin-users", user?.id] }); },
  });
  if (accounts.error instanceof LibraryError && accounts.error.status === 403) {
    return <main className="shell"><h1>Administrator access required</h1></main>;
  }
  return <main className="shell"><h1>Backoffice</h1>
    <form onSubmit={event => { event.preventDefault(); setSearch(input.trim()); setPage(1); }}>
      <label>Find an account <input type="search" maxLength={100} value={input} onChange={event => setInput(event.target.value)} /></label>
      <button className="auth-secondary">Search</button>
    </form>
    {accounts.isPending && <p role="status">Loading accounts…</p>}
    {accounts.isError && <p role="alert">Could not load accounts. <button onClick={() => void accounts.refetch()}>Retry</button></p>}
    {badge.isError && <p role="alert">Could not update the badge.</p>}
    {accounts.data && <section><h2>Accounts ({accounts.data.total})</h2>
      {accounts.data.data.map(account => <article key={account.id}>
        <h3>{account.name}</h3>
        <p>{account.username && "@"+account.username+" · "}Joined {account.created_at.slice(0, 10)}</p>
        <button className="auth-secondary" disabled={badge.isPending} onClick={() => badge.mutate(account)}>
          {account.inner_sleeve ? "Remove Inner Sleeve" : "Grant Inner Sleeve"}
        </button>
      </article>)}
      <nav aria-label="Account pages">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span> {page} / {accounts.data.last_page} </span>
        <button disabled={page >= accounts.data.last_page} onClick={() => setPage(page + 1)}>Next</button>
      </nav>
    </section>}
  </main>;
}
