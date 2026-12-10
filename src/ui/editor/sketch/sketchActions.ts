/**
 * Sketch verbs for the editor UI (SPEC §5.6, #16/#17). Each is one undo step (projectStore.commit),
 * except the opacity slider, which records one step per drag (begin/update/endSketchOpacity).
 */
import * as cmd from '../../../core/commands'
import type { ComicFrame, ComicProject } from '../../../core/schema'
import { putAsset } from '../../../storage'
import type { SketchImportResult } from '../../sketch/SketchImportDialog'
import { zoomToFrame } from '../../store/actions'
import { useEditorStore } from '../../store/editorStore'
import { beginGesture, commit, endGesture, getProject, isGestureActive, updateGesture, useProjectStore } from '../../store/projectStore'

/** Step for the on-screen rotate buttons (degrees). */
export const SKETCH_ROTATE_STEP_DEG = 15
/** Factor for the on-screen bigger/smaller buttons. */
export const SKETCH_SCALE_STEP = 1.15

export function findFrame(project: ComicProject | null, pageId: string, frameId: string): ComicFrame | undefined {
  return project?.pages.find((p) => p.id === pageId)?.frames.find((f) => f.id === frameId)
}

/**
 * "Use sketch" from the import dialog: store the cleaned JPEG, set it as the frame's sketch (asset
 * registration + placement = ONE undo step), then make sure the frame is open in Draw Mode so the
 * child can place it right away (the new sketch is unlocked = placement mode).
 */
export async function importSketch(pageId: string, frameId: string, result: SketchImportResult): Promise<void> {
  const meta = await putAsset(result.blob, { widthPx: result.widthPx, heightPx: result.heightPx })
  if (!findFrame(useProjectStore.getState().project, pageId, frameId)) return // frame deleted meanwhile
  commit((p) => cmd.setSketch(p, pageId, frameId, meta), pageId)
  const ed = useEditorStore.getState()
  if (ed.currentPageId === pageId && (ed.mode !== 'draw' || ed.activeFrameId !== frameId)) await zoomToFrame(frameId)
}

export function setSketchLocked(pageId: string, frameId: string, locked: boolean): void {
  commit((p) => cmd.setSketchLocked(p, pageId, frameId, locked), pageId)
}

/** Unlock (and show) the sketch to re-place it: one undo step. */
export function startPlacingSketch(pageId: string, frameId: string): void {
  commit((p) => cmd.setSketchLocked(cmd.setSketchVisible(p, pageId, frameId, true), pageId, frameId, false), pageId)
}

export function setSketchVisible(pageId: string, frameId: string, visible: boolean): void {
  commit((p) => cmd.setSketchVisible(p, pageId, frameId, visible), pageId)
}

export function removeSketch(pageId: string, frameId: string): void {
  commit((p) => cmd.removeSketch(p, pageId, frameId), pageId)
}

export function fitSketch(pageId: string, frameId: string): void {
  commit((p) => cmd.resetSketchTransform(p, pageId, frameId), pageId)
}

/** Rotate by `deltaDeg` and/or scale by `factor` about the sketch center. */
export function nudgeSketch(pageId: string, frameId: string, factor: number, deltaDeg: number): void {
  commit((p) => {
    const f = findFrame(p, pageId, frameId)
    const meta = f?.sketch.assetId ? p.assets[f.sketch.assetId] : undefined
    if (!f || !meta) return p
    const t = cmd.scaleRotateSketch(f.sketch.transform, { width: meta.widthPx, height: meta.heightPx }, factor, deltaDeg)
    return cmd.updateSketchTransform(p, pageId, frameId, t)
  }, pageId)
}

// --- opacity slider: one undo step per drag ----------------------------------------------------------

let opacityStart: ComicProject | null = null

export function updateSketchOpacity(pageId: string, frameId: string, opacity: number): void {
  if (!isGestureActive() || !opacityStart) {
    beginGesture()
    opacityStart = getProject()
  }
  updateGesture(cmd.setSketchOpacity(opacityStart, pageId, frameId, opacity))
}

export function endSketchOpacity(pageId: string): void {
  if (!opacityStart) return
  opacityStart = null
  endGesture(pageId)
}
