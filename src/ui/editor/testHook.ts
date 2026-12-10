/**
 * e2e / debugging hook: `window.__comicStudio`. Kept in production for the prototype.
 */
import { pageToScreen } from '../../core/geometry'
import { drawToolPerf } from '../../input/drawTools'
import type { ComicProject, Point } from '../../core/schema'
import { useEditorStore } from '../store/editorStore'
import { useProjectStore } from '../store/projectStore'

export interface ComicStudioTestHook {
  getProject(): ComicProject | null
  editor: typeof useEditorStore
  project: typeof useProjectStore
  /** Page coords → viewport (client) coords of the editor canvas. */
  pageToClient(p: Point): Point
  /** Dev perf counters (ink JS ms per pointer batch, fill-eraser query ms). */
  perf: typeof drawToolPerf
}

declare global {
  interface Window {
    __comicStudio?: ComicStudioTestHook
  }
}

export function installTestHook(): void {
  window.__comicStudio = {
    getProject: () => useProjectStore.getState().project,
    editor: useEditorStore,
    project: useProjectStore,
    pageToClient(p) {
      const el = document.querySelector('[data-testid="editor-canvas"]')
      const r = el?.getBoundingClientRect() ?? { left: 0, top: 0 }
      const s = pageToScreen(useEditorStore.getState().camera, p)
      return { x: s.x + r.left, y: s.y + r.top }
    },
    perf: drawToolPerf,
  }
}
