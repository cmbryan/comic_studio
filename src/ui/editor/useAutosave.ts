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

    const flush = () => {
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
      const project = useProjectStore.getState().project
      if (!project || project === lastSaved) return
      lastSaved = project
      const toSave = { ...project, updatedAt: new Date().toISOString() }
      saveProject(toSave, { keepAssetIds: historyAssetIds() }).catch((err) => console.error('autosave failed', err))
      if (project.pages[0] !== lastCoverPage && coverTimer === undefined) {
        const wait = Math.max(0, COVER_THROTTLE_MS - (Date.now() - lastCoverAt))
        coverTimer = window.setTimeout(() => void saveCover(useProjectStore.getState().project ?? project), wait)
      }
    }

    const schedule = () => {
      if (timer !== undefined) clearTimeout(timer)
      timer = window.setTimeout(() => {
        // never save a half-finished drag; retry after it ends
        if (isGestureActive()) schedule()
        else flush()
      }, AUTOSAVE_DEBOUNCE_MS)
    }

    const unsub = useProjectStore.subscribe((s, prev) => {
      if (s.project !== prev.project && s.project !== lastSaved) schedule()
    })
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', flush)

    return () => {
      unsub()
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', flush)
      flush()
      if (coverTimer !== undefined) {
        clearTimeout(coverTimer)
        const p = useProjectStore.getState().project
        if (p) void saveCover(p)
      }
    }
  }, [])
}
