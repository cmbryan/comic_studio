/**
 * Autosave (SPEC §5.11): saveProject ~1s after the last change, immediately on
 * visibilitychange(hidden) / pagehide / unmount; cover thumbnail (first page) throttled.
 * Self-contained so it can be swapped for the storage layer's own autosaver.
 */
import { useEffect } from 'react'
import { AUTOSAVE_DEBOUNCE_MS } from '../../core/constants'
import type { ComicProject } from '../../core/schema'
import { renderCoverBlob } from '../../render/thumbnails'
import { saveCoverThumbnail, saveProject } from '../../storage'
import { isGestureActive, useProjectStore } from '../store/projectStore'

const COVER_THROTTLE_MS = 15_000

/** Flush of the mounted editor's autosaver (null when no editor is mounted). */
let activeFlush: (() => Promise<void>) | null = null

/**
 * Save any pending change now and resolve once it (and any save already in flight) is stored.
 * Used by Back Up (`prepare`) so the backup file contains the latest edits. No-op without an editor.
 */
export function flushAutosave(): Promise<void> {
  return activeFlush ? activeFlush() : Promise.resolve()
}

/** Asset ids referenced anywhere in the in-memory undo/redo history (kept from GC). */
function historyAssetIds(): string[] {
  const t = useProjectStore.temporal.getState()
  const ids = new Set<string>()
  for (const s of [...t.pastStates, ...t.futureStates]) for (const id of Object.keys(s.project?.assets ?? {})) ids.add(id)
  return [...ids]
}

export function useAutosave(): void {
  useEffect(() => {
    let timer: number | undefined
    let lastSaved: ComicProject | null = useProjectStore.getState().project
    let lastCoverAt = 0
    let lastCoverPage: unknown = null
    let coverTimer: number | undefined
    /** Last save started (resolves when stored; never rejects). */
    let inflight: Promise<void> = Promise.resolve()

    const saveCover = async (project: ComicProject) => {
      coverTimer = undefined
      lastCoverAt = Date.now()
      lastCoverPage = project.pages[0]
      try {
        const blob = await renderCoverBlob(project)
        if (blob) await saveCoverThumbnail(project.id, blob)
      } catch (err) {
        console.warn('cover thumbnail failed', err)
      }
    }

    const flush = (): Promise<void> => {
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
      const project = useProjectStore.getState().project
      if (!project || project === lastSaved) return inflight
      lastSaved = project
      const toSave = { ...project, updatedAt: new Date().toISOString() }
      const prev = inflight
      inflight = prev
        .then(() => saveProject(toSave, { keepAssetIds: historyAssetIds() }))
        .catch((err: unknown) => console.error('autosave failed', err))
      if (project.pages[0] !== lastCoverPage && coverTimer === undefined) {
        const wait = Math.max(0, COVER_THROTTLE_MS - (Date.now() - lastCoverAt))
        coverTimer = window.setTimeout(() => void saveCover(useProjectStore.getState().project ?? project), wait)
      }
      return inflight
    }
    activeFlush = flush

    const schedule = () => {
      if (timer !== undefined) clearTimeout(timer)
      timer = window.setTimeout(() => {
        // never save a half-finished drag; retry after it ends
        if (isGestureActive()) schedule()
        else void flush()
      }, AUTOSAVE_DEBOUNCE_MS)
    }

    const unsub = useProjectStore.subscribe((s, prev) => {
      if (s.project !== prev.project && s.project !== lastSaved) schedule()
    })
    /** Render a throttled-but-pending cover now (leaving the page would otherwise drop it). */
    const flushCover = () => {
      if (coverTimer === undefined) return
      clearTimeout(coverTimer)
      const p = useProjectStore.getState().project
      if (p) void saveCover(p)
    }
    const onHidden = () => {
      if (document.visibilityState !== 'hidden') return
      void flush()
      flushCover()
    }
    document.addEventListener('visibilitychange', onHidden)
    const onPageHide = () => {
      void flush()
      flushCover()
    }
    window.addEventListener('pagehide', onPageHide)
    // Refresh the cover once per editor session (catches covers lost to a reload or crash);
    // delayed so fonts and background images are ready.
    coverTimer = window.setTimeout(() => {
      const p = useProjectStore.getState().project
      if (p) void saveCover(p)
    }, 2000)

    return () => {
      unsub()
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', onPageHide)
      if (activeFlush === flush) activeFlush = null
      void flush()
      flushCover()
    }
  }, [])
}
