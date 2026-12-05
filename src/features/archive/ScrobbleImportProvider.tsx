import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import { runScrobbleImport } from "./runScrobbleImport";
import { importScrobbles, lastFmImportKey, readLastFmImport } from "./studioApi";
import { discardImport, finishImport, readImport, readImportFile, saveImport, startImport, type SavedImport } from "./scrobbleImportStorage";

type ImportState = {
  job?: SavedImport; ready: boolean; running: boolean; otherTab: boolean; message: string;
  begin: (file?: File) => void; pause: () => void; discard: () => void;
};
const ImportContext = createContext<ImportState | null>(null);

export function useScrobbleImport() { return useContext(ImportContext); }

export function ScrobbleImportProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  return auth.user
    ? <AccountImport key={auth.user.id} user={auth.user.id} changingAccount={auth.changingAccount}>{children}</AccountImport>
    : children;
}

function AccountImport({ user, changingAccount, children }: { user: number; changingAccount: boolean; children: ReactNode }) {
  const client = useQueryClient();
  const serverImport = useQuery({
    queryKey: lastFmImportKey(user),
    queryFn: ({ signal }) => readLastFmImport(user, signal),
    enabled: !changingAccount,
    refetchInterval: query => {
      const status = query.state.data?.job?.status;
      return status === "queued" || status === "processing" ? 3000 : false;
    },
  });
  const serverJob = serverImport.data?.job;
  useEffect(() => {
    if (serverJob?.status === "completed" || serverJob?.status === "failed") {
      void client.invalidateQueries({ queryKey: ["library", user] });
    }
  }, [client, serverJob?.id, serverJob?.status, user]);

  const controller = useRef<AbortController | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const [job, setJob] = useState<SavedImport>();
  const [ready, setReady] = useState(false);
  const [running, setRunning] = useState(false);
  const [otherTab, setOtherTab] = useState(false);
  const [message, setMessage] = useState("");
  const lock = `spine-lastfm-import:${user}`;
  const pause = () => controller.current?.abort();

  useLayoutEffect(() => {
    if (changingAccount) controller.current?.abort();
  }, [changingAccount]);
  useLayoutEffect(() => () => controller.current?.abort(), []);

  useEffect(() => {
    let active = true;
    let revision = 0;
    async function refresh() {
      const current = ++revision;
      try {
        const [saved, locks] = await Promise.all([readImport(user), navigator.locks?.query()]);
        if (!active || current !== revision || controller.current) return;
        setJob(saved);
        setOtherTab(Boolean(locks?.held?.some(entry => entry.name === lock)));
      } catch {
        if (active) setMessage("Unable to read the saved import in this browser.");
      } finally { if (active) setReady(true); }
    }
    void refresh();
    const updates = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(lock);
    const account = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("rotation-account");
    channel.current = updates;
    if (updates) updates.onmessage = () => {
      void refresh();
      void client.invalidateQueries({ queryKey: ["library", user] });
    };
    if (account) account.onmessage = event => { if (event.data === "changed") controller.current?.abort(); };
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      updates?.close();
      account?.close();
      channel.current = null;
      window.removeEventListener("focus", refresh);
    };
  }, [client, lock, user]);

  async function begin(file?: File) {
    if (controller.current || changingAccount) return;
    if (!navigator.locks) { setMessage("This browser cannot safely coordinate imports across tabs."); return; }
    const run = new AbortController();
    controller.current = run;
    setRunning(true);
    setOtherTab(false);
    setMessage(file ? "Saving CSV on this browser…" : "Opening saved CSV…");
    try {
      await navigator.locks.request(lock, { ifAvailable: true }, async held => {
        if (!held) { setOtherTab(true); setMessage("An import is running in another tab."); return; }
        run.signal.throwIfAborted();
        let current = await readImport(user);
        if (file && (!current || current.completedAt)) {
          current = { user, name: file.name, progress: { imported: 0, skipped: 0, rejected: 0 } };
          await startImport(current, file);
        }
        const blob = current && !current.completedAt ? await readImportFile(user) : undefined;
        if (!current || !blob) { setJob(current); throw new Error("No saved CSV to resume."); }
        let saved = current;
        setJob(saved);
        channel.current?.postMessage("updated");
        setMessage("Importing scrobbles…");
        await runScrobbleImport(blob, (rows, signal) => importScrobbles(user, rows, signal), run.signal, (_progress, delay) => {
          setMessage(delay ? `Rate limit reached. Retrying in ${delay} seconds…` : "Importing scrobbles…");
        }, { progress: saved.progress, save: async progress => {
          const updated = { ...saved, progress };
          await saveImport(updated);
          saved = updated;
          setJob(updated);
          channel.current?.postMessage("updated");
        } });
        const completed = { ...saved, completedAt: new Date().toISOString() };
        await finishImport(completed);
        setJob(completed);
        setMessage("");
      });
    } catch (error) {
      setMessage(run.signal.aborted ? "Import paused. Resume it from the saved CSV."
        : error instanceof Error ? error.message : "Import interrupted. Try resuming.");
    } finally {
      controller.current = null;
      setRunning(false);
      channel.current?.postMessage("updated");
      void client.invalidateQueries({ queryKey: ["library", user] });
    }
  }

  async function discard() {
    if (controller.current || changingAccount || !navigator.locks) return;
    try {
      await navigator.locks.request(lock, { ifAvailable: true }, async held => {
        if (!held) { setOtherTab(true); return; }
        await discardImport(user);
        setJob(undefined);
        setMessage("");
      });
      channel.current?.postMessage("updated");
    } catch { setMessage("Unable to discard the saved file."); }
  }

  return <ImportContext.Provider value={{ job, ready, running, otherTab, message, begin, pause, discard }}>{children}</ImportContext.Provider>;
}
