import type { ImportProgress } from "./runScrobbleImport";

export type SavedImport = {
  user: number; name: string; progress: ImportProgress; completedAt?: string;
};

function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("spine-lastfm-import", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("jobs", { keyPath: "user" });
      request.result.createObjectStore("files");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction<T>(stores: string[], mode: IDBTransactionMode, operation: (tx: IDBTransaction) => IDBRequest<T>) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      const request = operation(tx);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error ?? new Error("Unable to save the import."));
    });
  } finally { db.close(); }
}

export const readImport = (user: number) => transaction<SavedImport | undefined>(["jobs"], "readonly", tx => tx.objectStore("jobs").get(user));
export const readImportFile = (user: number) => transaction<Blob | undefined>(["files"], "readonly", tx => tx.objectStore("files").get(user));
export const saveImport = (job: SavedImport) => transaction(["jobs"], "readwrite", tx => tx.objectStore("jobs").put(job));
export const startImport = (job: SavedImport, file: File) => transaction(["jobs", "files"], "readwrite", tx => {
  tx.objectStore("files").put(file, job.user);
  return tx.objectStore("jobs").put(job);
});
export const finishImport = (job: SavedImport) => transaction(["jobs", "files"], "readwrite", tx => {
  tx.objectStore("files").delete(job.user);
  return tx.objectStore("jobs").put(job);
});
export const discardImport = (user: number) => transaction(["jobs", "files"], "readwrite", tx => {
  tx.objectStore("files").delete(user);
  return tx.objectStore("jobs").delete(user);
});
