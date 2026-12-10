/**
 * Bubble verbs for the UI and input layers (#22): select, add, delete, restyle, and the text-edit
 * session that drives the textarea overlay.
 *
 * Undo (SPEC §5.10): add + first text = ONE step; a committed text edit = one step; an edit that
 * changes nothing, or a new bubble left empty, records nothing. The edit session runs inside a
 * projectStore gesture (history paused) so the bubble re-renders live while typing.
 */
import { create } from 'zustand'
import type { BubbleLayout } from '../../../core/bubbles/layout'
import { resolveBubble } from '../../../core/bubbles/position'
import * as cmd from '../../../core/commands'
import { pageToScreen, screenToPage, trimRect, viewportInnerRect, type Camera } from '../../../core/geometry'
import type { BubbleElement, BubbleSizePreset, BubbleVariant, ComicPage, Point } from '../../../core/schema'
import { getBubbleLayout } from '../../../render/drawBubble'
import { currentPage } from '../../store/actions'
import { animateCamera, CHROME_INSETS } from '../../store/camera'
import { useEditorStore } from '../../store/editorStore'
import { beginGesture, cancelGesture, commit, endGesture, getProject, isGestureActive, updateGesture, useProjectStore } from '../../store/projectStore'

// --- layout measuring (outside the renderer) ------------------------------------------------------

let measureCtx: CanvasRenderingContext2D | null = null

/** Cached bubble layout measured on a private 2D context (same cache as the renderer). */
export function bubbleLayout(bubble: BubbleElement): BubbleLayout {
  measureCtx ??= document.createElement('canvas').getContext('2d')!
  return getBubbleLayout(measureCtx, bubble)
}

// --- selection ----------------------------------------------------------------------------------

/** Select a bubble (null = deselect). In Layout Mode this deselects the frame (one selection). */
export function selectBubble(bubbleId: string | null): void {
  const { mode, selectedBubbleId } = useEditorStore.getState()
  if (bubbleId === null) {
    if (selectedBubbleId !== null) useEditorStore.setState({ selectedBubbleId: null })
    return
  }
  useEditorStore.setState(mode === 'layout' ? { selectedBubbleId: bubbleId, selectedFrameId: null } : { selectedBubbleId: bubbleId })
}

function selectedOnCurrentPage(bubbleId: string): { page: ComicPage; bubble: BubbleElement } | null {
  const page = currentPage()
  const bubble = page?.bubbles.find((b) => b.id === bubbleId)
  return page && bubble ? { page, bubble } : null
}

// --- add / delete / restyle ---------------------------------------------------------------------

/** Where a new bubble goes: active frame center (Draw Mode) or the visible page center (Layout Mode). */
function newBubbleCenter(page: ComicPage): Point {
  const ed = useEditorStore.getState()
  const project = getProject()
  let c: Point
  const active = ed.mode === 'draw' ? page.frames.find((f) => f.id === ed.activeFrameId) : undefined
  if (active) {
    c = { x: active.bounds.x + active.bounds.width / 2, y: active.bounds.y + active.bounds.height / 2 }
  } else {
    const inner = viewportInnerRect({ ...ed.viewport, insets: CHROME_INSETS[ed.mode] })
    c = screenToPage(ed.camera, { x: inner.x + inner.width / 2, y: inner.y + inner.height / 2 })
    const t = trimRect(project.pageConfig, page.layout)
    c = { x: Math.min(t.x + t.width, Math.max(t.x, c.x)), y: Math.min(t.y + t.height, Math.max(t.y, c.y)) }
  }
  // don't stack exactly on top of another bubble
  const step = 60
  for (let i = 0; i < 20 && page.bubbles.some((b) => samePoint(resolveBubble(page, b).center, c)); i++) c = { x: c.x + step, y: c.y + step }
  return { x: Math.round(c.x), y: Math.round(c.y) }
}

const samePoint = (a: Point, b: Point) => Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1

/** Add a bubble and open its text editor. Add + first text = one undo step (none if left empty). */
export function addBubbleAction(variant: BubbleVariant): string | null {
  finishBubbleEdit()
  const page = currentPage()
  if (!page) return null
  const center = newBubbleCenter(page)
  beginGesture()
  const r = cmd.addBubble(getProject(), page.id, variant, center)
  updateGesture(r.project)
  useEditorStore.setState((s) => ({ toolOptions: { ...s.toolOptions, bubbleVariant: variant } }))
  selectBubble(r.bubbleId)
  startBubbleEdit(r.bubbleId, { isNew: true })
  return r.bubbleId
}

export function deleteBubbleAction(bubbleId: string): void {
  const page = currentPage()
  if (!page) return
  if (useBubbleEditStore.getState().session?.bubbleId === bubbleId) cancelBubbleEdit()
  if (!page.bubbles.some((b) => b.id === bubbleId)) return
  commit((p) => cmd.deleteBubble(p, page.id, bubbleId), page.id)
  selectBubble(null)
}

export function setBubbleVariantAction(bubbleId: string, variant: BubbleVariant): void {
  const page = currentPage()
  if (!page) return
  commit((p) => cmd.setBubbleVariant(p, page.id, bubbleId, variant), page.id)
}

export function setBubbleSizeAction(bubbleId: string, size: BubbleSizePreset): void {
  const page = currentPage()
  if (!page) return
  commit((p) => cmd.setBubbleSize(p, page.id, bubbleId, size), page.id)
}

// --- text editing session -------------------------------------------------------------------------

export interface BubbleEditSession {
  pageId: string
  bubbleId: string
  /** Bubble was created for this edit (cancel / empty → it disappears without history). */
  isNew: boolean
  originalText: string
  /** Camera to return to after editing, if editing moved it. */
  restoreCamera: Camera | null
}

export const useBubbleEditStore = create<{ session: BubbleEditSession | null }>(() => ({ session: null }))

export function isEditingBubble(): boolean {
  return useBubbleEditStore.getState().session !== null
}

/** Smallest on-screen bubble font while editing (CSS px); the camera zooms in to reach it. */
export const EDIT_MIN_FONT_CSS_PX = 22

/**
 * Camera that shows the bubble readable and in the upper part of the canvas (clear of an on-screen
 * keyboard), or null when the current camera already does.
 */
export function editCamera(bubble: BubbleElement, page: ComicPage): Camera | null {
  const ed = useEditorStore.getState()
  const layout = bubbleLayout(bubble)
  const { center } = resolveBubble(page, bubble)
  const vp = ed.viewport
  const insets = CHROME_INSETS[ed.mode]
  const maxScale = (vp.width * 0.9) / Math.max(1, layout.bodyWidth)
  const wanted = EDIT_MIN_FONT_CSS_PX / layout.fontPx
  const scale = ed.camera.scale >= wanted ? ed.camera.scale : Math.max(ed.camera.scale, Math.min(wanted, maxScale))
  const top = insets.top + 8
  const upperLimit = top + (vp.height - top) * 0.45
  const s = pageToScreen(ed.camera, center)
  const halfH = (layout.bodyHeight / 2) * ed.camera.scale
  const fine = scale === ed.camera.scale && s.y - halfH >= top && s.y <= upperLimit && s.x > 0 && s.x < vp.width
  if (fine) return null
  const target = { x: vp.width / 2, y: Math.max(top + (layout.bodyHeight / 2) * scale + 12, top + (vp.height - top) * 0.28) }
  return { scale, x: target.x - center.x * scale, y: target.y - center.y * scale }
}

/**
 * Open the text editor on a bubble of the current page. For existing bubbles this starts the
 * (paused-history) gesture; new bubbles are already inside the gesture addBubbleAction began.
 */
export function startBubbleEdit(bubbleId: string, opts: { isNew?: boolean } = {}): void {
  const cur = useBubbleEditStore.getState().session
  if (cur?.bubbleId === bubbleId) return
  if (cur) finishBubbleEdit()
  const found = selectedOnCurrentPage(bubbleId)
  if (!found) return
  if (!opts.isNew) beginGesture()
  const before = useEditorStore.getState().camera
  const cam = editCamera(found.bubble, found.page)
  if (cam) void animateCamera(cam)
  selectBubble(bubbleId)
  useBubbleEditStore.setState({
    session: { pageId: found.page.id, bubbleId, isNew: !!opts.isNew, originalText: found.bubble.text, restoreCamera: cam ? before : null },
  })
}

/** Live text update while typing (rendered, not recorded). */
export function updateBubbleEditText(text: string): void {
  const s = useBubbleEditStore.getState().session
  if (!s) return
  if (!isGestureActive()) {
    // something else ended our gesture (e.g. undo): drop the session
    useBubbleEditStore.setState({ session: null })
    return
  }
  const project = useProjectStore.getState().project
  if (!project?.pages.find((p) => p.id === s.pageId)?.bubbles.some((b) => b.id === s.bubbleId)) return
  updateGesture(cmd.setBubbleText(project, s.pageId, s.bubbleId, text))
}

function endSession(): BubbleEditSession | null {
  const s = useBubbleEditStore.getState().session
  if (!s) return null
  useBubbleEditStore.setState({ session: null })
  if (s.restoreCamera) void animateCamera(s.restoreCamera)
  return s
}

/** Commit the edit (Done / blur / tap elsewhere). Idempotent. */
export function finishBubbleEdit(): void {
  const s = endSession()
  if (!s || !isGestureActive()) return
  const project = getProject()
  const bubble = project.pages.find((p) => p.id === s.pageId)?.bubbles.find((b) => b.id === s.bubbleId)
  if (!bubble) {
    cancelGesture()
    return
  }
  const text = bubble.text.replace(/\s+$/, '')
  if (text.trim() === '') {
    if (s.isNew) cancelGesture()
    else {
      updateGesture(cmd.deleteBubble(project, s.pageId, s.bubbleId))
      endGesture(s.pageId)
    }
    selectBubble(null)
    return
  }
  if (!s.isNew && text === s.originalText) {
    cancelGesture()
    return
  }
  if (text !== bubble.text) updateGesture(cmd.setBubbleText(project, s.pageId, s.bubbleId, text))
  endGesture(s.pageId)
}

/** Escape: discard the edit (a new bubble disappears). */
export function cancelBubbleEdit(): void {
  const s = endSession()
  if (!s) return
  if (isGestureActive()) cancelGesture()
  if (s.isNew) selectBubble(null)
}
