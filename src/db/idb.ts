// Minimal promise-based IndexedDB wrapper.
const DB_NAME = 'pauza'
const DB_VERSION = 1

export type StoreName = 'kv' | 'srs' | 'events' | 'packs' | 'audio'

let dbp: Promise<IDBDatabase> | null = null

export function openDb(): Promise<IDBDatabase> {
  if (dbp) return dbp
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv')
      if (!db.objectStoreNames.contains('srs')) db.createObjectStore('srs', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('events')) {
        const s = db.createObjectStore('events', { keyPath: 'id', autoIncrement: true })
        s.createIndex('t', 't')
      }
      if (!db.objectStoreNames.contains('packs')) db.createObjectStore('packs', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('audio')) db.createObjectStore('audio')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbp
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return wrap(fn(db.transaction(store, mode).objectStore(store)))
}

export const kvGet = <T>(key: string) => tx<T | undefined>('kv', 'readonly', (s) => s.get(key))
export const kvSet = (key: string, value: unknown) => tx('kv', 'readwrite', (s) => s.put(value, key))

export const getAll = <T>(store: StoreName) => tx<T[]>(store, 'readonly', (s) => s.getAll())
export const put = (store: StoreName, value: unknown, key?: IDBValidKey) => tx(store, 'readwrite', (s) => s.put(value, key))
export const del = (store: StoreName, key: IDBValidKey) => tx(store, 'readwrite', (s) => s.delete(key))
export const get = <T>(store: StoreName, key: IDBValidKey) => tx<T | undefined>(store, 'readonly', (s) => s.get(key))
export const getAllKeys = (store: StoreName) => tx<IDBValidKey[]>(store, 'readonly', (s) => s.getAllKeys())

/** Put many values in one transaction. */
export async function putMany(store: StoreName, values: unknown[] | [IDBValidKey, unknown][], keyed = false): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(store, 'readwrite')
    const s = t.objectStore(store)
    for (const v of values) {
      if (keyed) {
        const [k, val] = v as [IDBValidKey, unknown]
        s.put(val, k)
      } else s.put(v)
    }
    t.oncomplete = () => resolve()
    t.onerror = () => reject(t.error)
  })
}

export async function clearStore(store: StoreName): Promise<void> {
  await tx(store, 'readwrite', (s) => s.clear())
}
