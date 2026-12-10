/**
 * Project store: the ONLY undoable state (SPEC §5.10). Zustand + zundo `temporal`.
 *
 * Tracked: `project` + `focusPageId` (the page the change touched, so undo/redo can navigate there).
 * A history entry is recorded whenever `project` changes identity while tracking is on.
 *
 * Rules for callers:
 * - Discrete edits: `commit(fn, pageId)` → exactly one undo step (none if fn returns the same project).
 * - Drags: `beginGesture()` → `updateGesture(p)` per move (no history) → `endGesture(pageId)` records
 *   exactly one step from the pre-gesture project to the final one; `cancelGesture()` reverts.
 * - Use core/commands for the actual mutations.
 */
import { temporal } from 'zundo'
import { create } from 'zustand'
import { UNDO_HISTORY_DEPTH } from '../../core/constants'
import type { ComicProject } from '../../core/schema'

export interface ProjectState {
  project: ComicProject | null
  /** Page touched by the most recent change; undo/redo navigates to it. */
  focusPageId: string | null
}

export const useProjectStore = create<ProjectState>()(
  temporal(() => ({ project: null, focusPageId: null }) as ProjectState, {
    limit: UNDO_HISTORY_DEPTH,
    partialize: (s) => ({ project: s.project, focusPageId: s.focusPageId }),
    equality: (a, b) => a.project === b.project,
  }),
)

export type ProjectStore = typeof useProjectStore

const temporalApi = () => useProjectStore.temporal.getState()

/** Current project; throws if none loaded (editor code only runs with a project). */
export function getProject(): ComicProject {
  const p = useProjectStore.getState().project
  if (!p) throw new Error('No project loaded')
  return p
}

/** Replace the project without history and clear undo/redo (open / close a project). */
export function loadProjectIntoStore(project: ComicProject | null): void {
  gesture = null
  const t = temporalApi()
  t.pause()
  useProjectStore.setState({ project, focusPageId: null })
  t.clear()
  t.resume()
}

/** Apply a pure command as one undo step. Returns the new project. */
export function commit(fn: (project: ComicProject) => ComicProject, focusPageId: string | null): ComicProject {
  if (gesture) cancelGesture()
  const project = getProject()
  const next = fn(project)
  if (next !== project) useProjectStore.setState({ project: next, focusPageId })
  return next
}

// --- gestures (history paused during drags) ------------------------------------------------------

let gesture: { start: ComicProject; startFocus: string | null } | null = null

export function isGestureActive(): boolean {
  return gesture !== null
}

export function beginGesture(): void {
  if (gesture) cancelGesture()
  const s = useProjectStore.getState()
  if (!s.project) return
  gesture = { start: s.project, startFocus: s.focusPageId }
  temporalApi().pause()
}

/** Live update during a drag: rendered, not recorded. */
export function updateGesture(project: ComicProject): void {
  if (!gesture) return
  useProjectStore.setState({ project })
}

/** Finish the drag: exactly one undo step (none if nothing changed). */
export function endGesture(focusPageId: string | null): void {
  if (!gesture) return
  const { start, startFocus } = gesture
  gesture = null
  const final = useProjectStore.getState().project
  // Rewind to the pre-gesture state while paused, then record start → final as a single step.
  useProjectStore.setState({ project: start, focusPageId: startFocus })
  temporalApi().resume()
  if (final && final !== start) useProjectStore.setState({ project: final, focusPageId })
}

export function cancelGesture(): void {
  if (!gesture) return
  const { start, startFocus } = gesture
  gesture = null
  useProjectStore.setState({ project: start, focusPageId: startFocus })
  temporalApi().resume()
}

// --- undo / redo -------------------------------------------------------------------------------

/** Undo one step. Returns the page the undone change touched (navigate there), if any. */
export function undo(): string | null {
  if (gesture) cancelGesture()
  const t = temporalApi()
  if (t.pastStates.length === 0) return null
  const touched = useProjectStore.getState().focusPageId
  t.undo()
  return touched
}

/** Redo one step. Returns the page the redone change touched, if any. */
export function redo(): string | null {
  if (gesture) cancelGesture()
  const t = temporalApi()
  if (t.futureStates.length === 0) return null
  t.redo()
  return useProjectStore.getState().focusPageId
}

export function canUndo(): boolean {
  return temporalApi().pastStates.length > 0
}

export function canRedo(): boolean {
  return temporalApi().futureStates.length > 0
}
