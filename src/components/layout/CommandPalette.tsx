import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../features/auth/AuthProvider";

export function CommandPalette() {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const navigate = useNavigate();
  const auth = useAuth();
  function open() {
    if (dialog.current?.open || document.querySelector("dialog[open]")) return;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery("");
    dialog.current?.showModal();
    input.current?.focus();
  }
  useEffect(() => {
    function shortcut(event: globalThis.KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (dialog.current?.open) dialog.current.close();
        else open();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  function go(path: string) { dialog.current?.close(); navigate(path); }
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = query.trim();
    if (value) { const term = value.slice(0,120); setRecent(old => [term, ...old.filter(item => item.toLowerCase() !== term.toLowerCase())].slice(0,5)); go(`/?${new URLSearchParams({ q: term })}`); }
  }
  return <>
    <button ref={trigger} className="command-trigger" type="button" onClick={open} aria-haspopup="dialog" aria-label="Search" aria-keyshortcuts="Control+k Meta+k"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.4 15.4 5 5"/></svg><span className="header-action-label">Search</span></button>
    <dialog ref={dialog} className="command-dialog" aria-labelledby="command-title" onClose={() => { const previous = previousFocus.current; if (previous?.isConnected) previous.focus(); else trigger.current?.focus(); }} onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="command-content">
        <div className="command-heading"><h2 id="command-title">Find a record</h2><button className="auth-secondary" type="button" onClick={() => dialog.current?.close()} aria-label="Close search">Esc ×</button></div>
        <form onSubmit={search} className="command-form"><label htmlFor="command-query" className="sr-only">Album or artist</label><input ref={input} id="command-query" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search albums or artists…" maxLength={120} /><button className="auth-secondary" type="submit" disabled={!query.trim()}>Search ↵</button></form>
        {recent.length > 0 && <><div className="command-history-heading"><p className="eyebrow">RECENT QUICK SEARCHES</p><button className="text-action" type="button" onClick={() => setRecent([])}>Clear</button></div><div className="command-links">{recent.map(term => <button key={term} type="button" onClick={() => go(`/?${new URLSearchParams({ q: term })}`)}>{term} ↗</button>)}</div></>}
        <p className="eyebrow">QUICK NAVIGATION</p>
        <div className="command-links">
          <button type="button" onClick={() => go("/")}>Explore catalogue</button>
          <button type="button" onClick={() => go("/library")}>Your library</button>
          {auth.status !== "disabled" && <button type="button" onClick={() => go("/friends")}>Friends & recommendations</button>}
          <button type="button" onClick={() => go("/about")}>About</button>
        </div>
      </div>
    </dialog>
  </>;
}
