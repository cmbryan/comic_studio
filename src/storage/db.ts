/** IndexedDB schema and connection (SPEC §5.11). Internal to src/storage. */
import { type DBSchema, type IDBPDatabase, openDB } from 'idb'
import { DB_NAME } from '../core/constants'
import type { AssetMeta, ComicProject } from '../core/schema'

export const DB_VERSION = 1

/** Denormalized per-project metadata so the home screen and asset GC never load full projects. */
export interface StoredSummary {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  pageCount: number
  lastBackupAt?: string
  /** Asset ids in the project's registry (GC roots). */
  assetIds: string[]
}

/** Bytes are stored as ArrayBuffer (not Blob) for robustness across browsers and test fakes. */
export interface StoredAsset {
  id: string
  mime: AssetMeta['mime']
  data: ArrayBuffer
}

export interface StoredThumbnail {
  projectId: string
  type: string
  data: ArrayBuffer
}

export interface ComicDB extends DBSchema {
  projects: { key: string; value: ComicProject }
  summaries: { key: string; value: StoredSummary }
  assets: { key: string; value: StoredAsset }
  thumbnails: { key: string; value: StoredThumbnail }
}

let dbPromise: Promise<IDBPDatabase<ComicDB>> | undefined

export function getDb(): Promise<IDBPDatabase<ComicDB>> {
  dbPromise ??= openDB<ComicDB>(DB_NAME, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore('projects', { keyPath: 'id' })
        db.createObjectStore('summaries', { keyPath: 'id' })
        db.createObjectStore('assets', { keyPath: 'id' })
        db.createObjectStore('thumbnails', { keyPath: 'projectId' })
      }
    },
    blocking() {
      // A newer tab wants to upgrade: let it.
      void closeDb()
    },
  })
  return dbPromise
}

/** Close the connection (next call reopens). Used by tests and on version change. */
export async function closeDb(): Promise<void> {
  const p = dbPromise
  dbPromise = undefined
  if (p) (await p).close()
}
