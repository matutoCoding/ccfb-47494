// IndexedDB 持久化层 —— 全部项目数据存浏览器本地，无后端

import type { StoreName } from './types';

const DB_NAME = 'helideck-downwash-db';
const DB_VERSION = 1;
const STORES: StoreName[] = [
  'aircraft',
  'helipads',
  'buildings',
  'pedestrianZones',
  'looseObjects',
  'routes',
  'reports',
  'settings',
];

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORES) {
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

export const db = {
  async getAll<T>(store: StoreName): Promise<T[]> {
    return tx(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
  },

  async get<T>(store: StoreName, id: string): Promise<T | undefined> {
    return tx(store, 'readonly', (s) => s.get(id) as IDBRequest<T | undefined>);
  },

  async put<T extends { id: string }>(store: StoreName, item: T): Promise<T> {
    await tx(store, 'readwrite', (s) => s.put(item));
    return item;
  },

  async bulkPut<T extends { id: string }>(store: StoreName, items: T[]): Promise<void> {
    const database = await openDb();
    await new Promise<void>((resolve, reject) => {
      const t = database.transaction(store, 'readwrite');
      const s = t.objectStore(store);
      for (const item of items) s.put(item);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  },

  async remove(store: StoreName, id: string): Promise<void> {
    await tx(store, 'readwrite', (s) => s.delete(id));
  },

  async clear(store: StoreName): Promise<void> {
    await tx(store, 'readwrite', (s) => s.clear());
  },
};

export function uid(prefix = 'id'): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `${prefix}-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}
