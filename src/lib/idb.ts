import { privateDbName } from "../../functions/src/shared/cache";

function openDb(uid: string) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(privateDbName(uid), 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function idbGet<T>(uid: string, key: string): Promise<T | null> {
  if (typeof indexedDB === "undefined") return null;
  const db = await openDb(uid);
  return new Promise((resolve, reject) => {
    const tx = db.transaction("kv", "readonly");
    const request = tx.objectStore("kv").get(key);
    request.onsuccess = () => resolve((request.result as T) ?? null);
    request.onerror = () => reject(request.error);
  });
}

export async function idbSet(uid: string, key: string, value: unknown) {
  if (typeof indexedDB === "undefined") return;
  const db = await openDb(uid);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("kv", "readwrite");
    tx.objectStore("kv").put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function idbDrop(uid: string) {
  if (typeof indexedDB === "undefined") return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(privateDbName(uid));
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}
