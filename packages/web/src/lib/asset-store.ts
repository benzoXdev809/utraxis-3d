/**
 * =============================================================================
 * Asset Store
 * =============================================================================
 *
 * Keeps the imported image or model between sessions. These files are far too
 * big for localStorage, so they live in IndexedDB, apart from the settings.
 */

const DATABASE = "utraxis3d";
/** Where files were kept before the app had its name */
const FORMER_DATABASE = "3dsvg";
const STORE = "assets";
const KEY = "file";

function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
  database = DATABASE
): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(database, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => { db.close(); resolve(request.result); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
    };
  });
}

/** The file saved under the former name, moved to the new one. */
async function moveFormer(): Promise<string> {
  const known = await indexedDB.databases?.();
  if (known && !known.some(({ name }) => name === FORMER_DATABASE)) return "";
  const saved: unknown = await run("readonly", (store) => store.get(KEY), FORMER_DATABASE);
  if (typeof saved !== "string") return "";
  await run("readwrite", (store) => store.put(saved, KEY));
  indexedDB.deleteDatabase(FORMER_DATABASE);
  return saved;
}

/** Returns "" when there is nothing saved, or when storage is blocked. */
export async function loadAsset(): Promise<string> {
  try {
    const saved: unknown = await run("readonly", (store) => store.get(KEY));
    return typeof saved === "string" ? saved : await moveFormer();
  } catch {
    return "";
  }
}

/** False when the file could not be kept: private browsing, or a full disk. */
export async function saveAsset(data: string): Promise<boolean> {
  try {
    if (data) await run("readwrite", (store) => store.put(data, KEY));
    else await run("readwrite", (store) => store.delete(KEY));
    return true;
  } catch {
    // Nothing is lost by failing to forget a file
    return !data;
  }
}
