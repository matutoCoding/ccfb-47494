// IndexedDB 轻量封装:机型库 / 停机坪库 / 评估报告
import type { AppDatabase, AssessmentResult, Helipad, HelicopterType } from '../types';

const DB_NAME = 'downwash-safety-db';
const DB_VERSION = 1;
const STORES = {
  helicopters: 'helicopters',
  helipads: 'helipads',
  assessments: 'assessments',
} as const;

type StoreName = keyof typeof STORES;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of Object.values(STORES)) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export async function idbPut<T extends { id: string }>(store: StoreName, value: T): Promise<void> {
  await tx(store, 'readwrite', (s) => s.put(value) as IDBRequest<IDBValidKey>);
}

export async function idbGet<T>(store: StoreName, id: string): Promise<T | undefined> {
  return tx(store, 'readonly', (s) => s.get(id) as IDBRequest<T | undefined>);
}

export async function idbGetAll<T>(store: StoreName): Promise<T[]> {
  return tx(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
}

export async function idbDelete(store: StoreName, id: string): Promise<void> {
  await tx(store, 'readwrite', (s) => s.delete(id) as IDBRequest<undefined>);
}

export async function idbClear(store: StoreName): Promise<void> {
  await tx(store, 'readwrite', (s) => s.clear() as IDBRequest<undefined>);
}

export async function loadDatabase(): Promise<AppDatabase> {
  const [helicopters, helipads, assessments] = await Promise.all([
    idbGetAll<HelicopterType>(STORES.helicopters),
    idbGetAll<Helipad>(STORES.helipads),
    idbGetAll<AssessmentResult>(STORES.assessments),
  ]);
  return { helicopters, helipads, assessments };
}

export { STORES };
