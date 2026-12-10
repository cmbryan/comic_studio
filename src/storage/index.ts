/**
 * Storage API (SPEC §5.11). CONTRACT shared by the home screen and the editor.
 * IndexedDB via `idb`, database `comic-studio`:
 * - `projects`: project JSON (validated + migrated on load)
 * - `summaries`: per-project list metadata (title, dates, page count, lastBackupAt, asset ids)
 * - `assets`: image bytes keyed by SHA-256 hex of the bytes (deduped across projects)
 * - `thumbnails`: cover thumbnail per project
 */
import { newId } from '../core/ids'
import type { AssetMeta, ComicProject } from '../core/schema'
import { parseProject } from '../core/validate'
import { getDb, type StoredSummary } from './db'

export { closeDb } from './db'

export interface ProjectSummary {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  pageCount: number
  /** ISO time of last successful backup, if any */
  lastBackupAt?: string
}

/**
 * Assets stored this session within this window are never GC'd, so a save that started before
 * the editor recorded a freshly imported asset in the project cannot delete it.
 */
export const ASSET_GC_GRACE_MS = 5 * 60_000
const recentlyPut = new Map<string, number>()

const toSummary = ({ assetIds: _, ...s }: StoredSummary): ProjectSummary => s

export async function listProjects(): Promise<ProjectSummary[]> {
  const db = await getDb()
  const all = await db.getAll('summaries')
  return all.map(toSummary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function getProjectSummary(id: string): Promise<ProjectSummary | undefined> {
  const s = await (await getDb()).get('summaries', id)
  return s && toSummary(s)
}

/**
 * Load a project. Runs schema migrations and validation; throws ProjectValidationError
 * if the stored JSON is unreadable.
 */
export async function loadProject(id: string): Promise<ComicProject | undefined> {
  const raw = await (await getDb()).get('projects', id)
  return raw && parseProject(raw)
}

/**
 * Persist project JSON as-is (the caller sets updatedAt). Unreferenced assets are garbage-collected:
 * an asset survives if any saved project references it, it is in `keepAssetIds` (assets still
 * referenced from in-session undo history), or it was stored in the last ASSET_GC_GRACE_MS.
 */
export async function saveProject(project: ComicProject, opts: { keepAssetIds?: Iterable<string> } = {}): Promise<void> {
  const db = await getDb()
  const tx = db.transaction(['projects', 'summaries'], 'readwrite')
  const summaries = tx.objectStore('summaries')
  const prev = await summaries.get(project.id)
  await tx.objectStore('projects').put(project)
  await summaries.put({
    id: project.id,
    title: project.title,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    pageCount: project.pages.length,
    ...(prev?.lastBackupAt ? { lastBackupAt: prev.lastBackupAt } : {}),
    assetIds: Object.keys(project.assets),
  })
  await tx.done
  await collectGarbage(opts.keepAssetIds)
  // First save of a new project: ask the browser to keep our data (idempotent, never prompts on Chrome).
  if (!prev) void requestPersistentStorage().catch(() => false)
}

/** Delete assets not referenced by any saved project, not in `keep` and not recently stored. */
async function collectGarbage(keep: Iterable<string> = []): Promise<void> {
  const tx = (await getDb()).transaction(['summaries', 'assets'], 'readwrite')
  const live = new Set(keep)
  for (const s of await tx.objectStore('summaries').getAll()) for (const id of s.assetIds) live.add(id)
  const now = Date.now()
  const assets = tx.objectStore('assets')
  for (const id of await assets.getAllKeys()) {
    const putAt = recentlyPut.get(id)
    if (live.has(id) || (putAt !== undefined && now - putAt < ASSET_GC_GRACE_MS)) continue
    await assets.delete(id)
  }
  await tx.done
}

export async function deleteProject(id: string): Promise<void> {
  const db = await getDb()
  const tx = db.transaction(['projects', 'summaries', 'thumbnails'], 'readwrite')
  await Promise.all([
    tx.objectStore('projects').delete(id),
    tx.objectStore('summaries').delete(id),
    tx.objectStore('thumbnails').delete(id),
  ])
  await tx.done
  await collectGarbage()
}

/** Copy of a project with a new id and title "<title> (copy)". Returns the new project. */
export async function duplicateProject(id: string): Promise<ComicProject> {
  const p = await loadProject(id)
  if (!p) throw new Error(`Project ${id} not found`)
  const now = new Date().toISOString()
  const copy: ComicProject = { ...p, id: newId(), title: `${p.title} (copy)`, createdAt: now, updatedAt: now }
  await saveProject(copy)
  const thumb = await getCoverThumbnail(id)
  if (thumb) await saveCoverThumbnail(copy.id, thumb)
  return copy
}

/** Record a successful backup (SPEC §5.11 reminder). */
export async function recordBackup(projectId: string, at: Date = new Date()): Promise<void> {
  const db = await getDb()
  const tx = db.transaction('summaries', 'readwrite')
  const s = await tx.store.get(projectId)
  if (s) await tx.store.put({ ...s, lastBackupAt: at.toISOString() })
  await tx.done
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** PNG / JPEG from magic bytes (Blob.type is unreliable for scans and files from zips). */
export function sniffImageMime(bytes: ArrayBuffer): AssetMeta['mime'] | undefined {
  const b = new Uint8Array(bytes, 0, Math.min(8, bytes.byteLength))
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  return undefined
}

/**
 * Store binary asset keyed by SHA-256 of its bytes (dedup: identical bytes are stored once).
 * Returns its registry entry. Throws if the bytes are not PNG or JPEG.
 */
export async function putAsset(blob: Blob, size: { widthPx: number; heightPx: number }): Promise<AssetMeta> {
  const data = await blob.arrayBuffer()
  const mime = sniffImageMime(data)
  if (!mime) throw new Error('Only PNG and JPEG images can be stored')
  const id = await sha256Hex(data)
  recentlyPut.set(id, Date.now())
  const db = await getDb()
  const tx = db.transaction('assets', 'readwrite')
  if ((await tx.store.getKey(id)) === undefined) await tx.store.put({ id, mime, data })
  await tx.done
  return { id, mime, widthPx: size.widthPx, heightPx: size.heightPx }
}

export async function getAsset(id: string): Promise<Blob | undefined> {
  const a = await (await getDb()).get('assets', id)
  return a && new Blob([a.data], { type: a.mime })
}

/** Cover thumbnail (first page render) shown on the home screen. */
/** Event (on globalThis, detail = project id) fired after a cover thumbnail is stored. */
export const COVER_UPDATED_EVENT = 'comic-studio:cover-updated'

export async function saveCoverThumbnail(projectId: string, blob: Blob): Promise<void> {
  const data = await blob.arrayBuffer()
  await (await getDb()).put('thumbnails', { projectId, type: blob.type || 'image/png', data })
  globalThis.dispatchEvent?.(new CustomEvent(COVER_UPDATED_EVENT, { detail: projectId }))
}

export async function getCoverThumbnail(projectId: string): Promise<Blob | undefined> {
  const t = await (await getDb()).get('thumbnails', projectId)
  return t && new Blob([t.data], { type: t.type })
}

/** Ask the browser to keep our storage (called automatically on first save of each new project). */
export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false
  return (await navigator.storage?.persist?.()) ?? false
}
