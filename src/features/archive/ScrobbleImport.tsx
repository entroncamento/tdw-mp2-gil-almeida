import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import { readImportFile } from "./scrobbleImportStorage";
import { useScrobbleImport } from "./ScrobbleImportProvider";
import { lastFmImportKey, readLastFmImport, uploadLastFmImport } from "./studioApi";

export function ScrobbleImport() {
  const { user, changingAccount } = useAuth();
  return user && !changingAccount ? <AccountScrobbleImport key={user.id} user={user.id} /> : null;
}

function AccountScrobbleImport({ user }: { user: number }) {
  const legacy = useScrobbleImport();
  const client = useQueryClient();
  const upload = useRef<AbortController | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  const latest = useQuery({
    queryKey: lastFmImportKey(user),
    queryFn: ({ signal }) => readLastFmImport(user, signal),
  });
  const job = latest.data?.job;
  const active = job?.status === "queued" || job?.status === "processing";

  useEffect(() => () => upload.current?.abort(), []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = new FormData(event.currentTarget).get("scrobbles");
    if (file instanceof File && file.name) void uploadFile(file);
  }

  async function uploadSavedFile(name: string) {
    try {
      const file = await readImportFile(user);
      if (!file) {
        setMessage("The saved CSV is unavailable. Select it again to import.");
        return;
      }
      await uploadFile(new File([file], name, { type: "text/csv" }));
    } catch {
      setMessage("Could not read the saved CSV. Select it again to import.");
    }
  }

  async function uploadFile(file: File) {
    if (upload.current) return;
    if (file.size === 0 || file.size > 64 * 1024 * 1024) {
      setMessage("Choose a non-empty CSV file up to 64 MiB.");
      return;
    }

    const request = new AbortController();
    upload.current = request;
    setUploading(true);
    setMessage("");
    try {
      const result = await uploadLastFmImport(user, file, request.signal);
      client.setQueryData(lastFmImportKey(user), result);
      void client.invalidateQueries({ queryKey: lastFmImportKey(user) });
    } catch (error) {
      if (!request.signal.aborted) {
        setMessage(error instanceof Error ? error.message : "The CSV could not be uploaded.");
        void latest.refetch();
      }
    } finally {
      upload.current = null;
      if (!request.signal.aborted) setUploading(false);
    }
  }

  return <section aria-labelledby="lastfm-import-title">
    <Link className="text-action" to="/archive?view=dna">← Back to Music DNA</Link>
    <h2 id="lastfm-import-title">Import Last.fm</h2>
    <p className="archive-muted">Once the upload is accepted, the import keeps running even if you close this tab.</p>
    {latest.isPending && <p role="status">Checking for a saved import…</p>}
    {latest.isError && <p role="alert">Could not check the import. <button type="button" onClick={() => void latest.refetch()}>Retry</button></p>}
    {job && <div role="status">
      <p><strong>{job.name}</strong></p>
      <p>{job.status === "queued" ? "Waiting for the worker…" : job.status === "processing" ? "Importing scrobbles…" : job.status === "completed" ? "Import complete" : job.error}</p>
      {job.finished_at && <time dateTime={job.finished_at}>{new Date(job.finished_at).toLocaleString("en-GB")}</time>}
      <p>{job.imported.toLocaleString("en-GB")} imported · {job.skipped.toLocaleString("en-GB")} duplicates · {job.rejected.toLocaleString("en-GB")} rejected</p>
    </div>}
    {active && <progress aria-label="CSV processed" max={job.size} value={job.position} />}
    {message && <p role="alert">{message}</p>}
    {uploading && <p role="status">Uploading CSV. Keep this page open until the upload is accepted.</p>}
    {latest.isSuccess && !active && <form className="archive-controls" onSubmit={submit}>
      <label>Last.fm CSV<input name="scrobbles" type="file" accept=".csv,text/csv" required disabled={uploading || legacy?.running} /></label>
      <button className="auth-submit" disabled={uploading || legacy?.running}>Import scrobbles</button>
    </form>}
    {!active && !uploading && legacy?.job && (!job || !legacy.job.completedAt) && <details>
      <summary>Previous browser import</summary>
      <p>{legacy.job.name} · {legacy.job.progress.imported.toLocaleString("en-GB")} imported</p>
      {legacy.message && <p role="status">{legacy.message}</p>}
      {legacy.job.completedAt && <p>Import complete · {legacy.job.progress.skipped} duplicates · {legacy.job.progress.rejected} rejected</p>}
      {!legacy.job.completedAt && (legacy.running
        ? <button className="auth-secondary" type="button" onClick={legacy.pause}>Pause import</button>
        : <div className="auth-actions">
          <button className="auth-secondary" type="button" onClick={() => void uploadSavedFile(legacy.job!.name)}>Upload saved CSV to worker</button>
          <button className="auth-secondary" type="button" onClick={legacy.discard}>Discard saved CSV</button>
        </div>)}
    </details>}
  </section>;
}
