/** Helpers for storage unit tests (fake-indexeddb). Not used by the app. */
import { deleteDB } from 'idb'
import { DB_NAME } from '../core/constants'
import { closeDb, getDb } from './db'

export async function resetDb(): Promise<void> {
  await closeDb()
  await deleteDB(DB_NAME)
}

export async function countAssets(): Promise<number> {
  return (await getDb()).count('assets')
}

/** Minimal valid PNG/JPEG-looking bytes (magic + payload) for asset tests. */
export function fakePng(seed: number): Blob {
  return new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, seed, seed + 1])], { type: 'image/png' })
}

export function fakeJpeg(seed: number): Blob {
  return new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, seed, seed + 2, seed + 3])], { type: 'image/jpeg' })
}
