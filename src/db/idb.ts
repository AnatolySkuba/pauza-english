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
    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => {
        dbp = null
        db.close()
      }
      db.onclose = () => { dbp = null }
      resolve(db)
    }
    req.onerror = () => {
      dbp = null
      reject(req.error)
    }
  })
  return dbp
}

export function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export type Stores = (name: StoreName) => IDBObjectStore

/** Await only requests on this transaction inside run. Publish changes after completion. */
export async function transaction<T>(names: StoreName[], mode: IDBTransactionMode, run: (store: Stores) => T | Promise<T>): Promise<T> {
  const db = await openDb()
  const t = db.transaction(names, mode)
  const done = new Promise<void>((resolve, reject) => {
    t.oncomplete = () => resolve()
    t.onabort = () => reject(t.error ?? new DOMException('Transaction aborted', 'AbortError'))
  })
  try {
    const value = await run((name) => t.objectStore(name))
    await done
    return value
  } catch (error) {
    // Synchronous failures (e.g. DataCloneError) do not auto-abort earlier writes.
    try { t.abort() } catch { /* already aborted */ }
    await done.catch(() => {})
    throw error
  }
}

export function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return transaction([store], mode, (s) => request(fn(s(store))))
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
  await transaction([store], 'readwrite', (stores) => {
    const s = stores(store)
    for (const v of values) {
      if (keyed) {
        const [k, val] = v as [IDBValidKey, unknown]
        s.put(val, k)
      } else s.put(v)
    }
  })
}

export async function clearStore(store: StoreName): Promise<void> {
  await tx(store, 'readwrite', (s) => s.clear())
}
