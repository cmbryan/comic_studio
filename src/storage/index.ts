/**
 * Storage API (SPEC §5.11). CONTRACT shared by the home screen and the editor.
 * Phase-0 stub: in-memory implementation so UI work can proceed; replaced by the IndexedDB
 * implementation (idb, database `comic-studio`) without changing these signatures.
 */
import type { AssetMeta, ComicProject } from '../core/schema'

export interface ProjectSummary {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  pageCount: number
  /** ISO time of last successful backup, if any */
  lastBackupAt?: string
}

const projects = new Map<string, ComicProject>()
const assets = new Map<string, Blob>()
const thumbs = new Map<string, Blob>()

export async function listProjects(): Promise<ProjectSummary[]> {
  return [...projects.values()]
    .map((p) => ({ id: p.id, title: p.title, createdAt: p.createdAt, updatedAt: p.updatedAt, pageCount: p.pages.length }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function loadProject(id: string): Promise<ComicProject | undefined> {
  const p = projects.get(id)
  return p && structuredClone(p)
}

/**
 * Persist project JSON. Unreferenced assets are garbage-collected, except ids in
 * `keepAssetIds` (assets still referenced from in-session undo history).
 */
export async function saveProject(project: ComicProject, _opts: { keepAssetIds?: Iterable<string> } = {}): Promise<void> {
  projects.set(project.id, structuredClone(project))
}

export async function deleteProject(id: string): Promise<void> {
  projects.delete(id)
  thumbs.delete(id)
}

/** Copy of a project with a new id and title "<title> (copy)". Returns the new project. */
export async function duplicateProject(id: string): Promise<ComicProject> {
  const p = projects.get(id)
  if (!p) throw new Error(`Project ${id} not found`)
  const copy: ComicProject = { ...structuredClone(p), id: Math.random().toString(36).slice(2), title: `${p.title} (copy)` }
  projects.set(copy.id, copy)
  return copy
}

/** Store binary asset keyed by SHA-256 of its bytes (dedup). Returns its registry entry. */
export async function putAsset(blob: Blob, size: { widthPx: number; heightPx: number }): Promise<AssetMeta> {
  const id = `stub-${assets.size}`
  assets.set(id, blob)
  return { id, mime: blob.type === 'image/png' ? 'image/png' : 'image/jpeg', ...size }
}

export async function getAsset(id: string): Promise<Blob | undefined> {
  return assets.get(id)
}

/** Cover thumbnail (first page render) shown on the home screen. */
export async function saveCoverThumbnail(projectId: string, blob: Blob): Promise<void> {
  thumbs.set(projectId, blob)
}

export async function getCoverThumbnail(projectId: string): Promise<Blob | undefined> {
  return thumbs.get(projectId)
}

/** Ask the browser to keep our storage (call after first project creation / install). */
export async function requestPersistentStorage(): Promise<boolean> {
  return (await navigator.storage?.persist?.()) ?? false
}
