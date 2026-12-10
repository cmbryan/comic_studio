/** Frame commands (SPEC §5.3). Pure: project in → new project out. */
import { FRAME_GUTTER_PX } from '../constants'
import { createFrame } from '../factories'
import { moveFrame, safeRects, unanchorBubble } from '../geometry'
import type { ComicFrame, ComicPage, ComicProject, Rect } from '../schema'
import { templateRects, type FrameTemplateId } from '../templates'
import { cloneFrameWithNewIds, CommandError, findFrame, mapFrame, mapPage, moveItem } from './util'

export interface FrameResult {
  project: ComicProject
  frameId: string
}

/**
 * Default rect for "Add Frame": half the (first) safe area, centered; cascades by two gutters
 * while an existing frame already sits exactly there.
 */
export function defaultFrameRect(project: ComicProject, page: ComicPage): Rect {
  const [safe] = safeRects(project.pageConfig, page.layout)
  const width = Math.round(safe.width / 2)
  const height = Math.round(safe.height / 3)
  let x = Math.round(safe.x + (safe.width - width) / 2)
  let y = Math.round(safe.y + (safe.height - height) / 2)
  const step = FRAME_GUTTER_PX * 2
  for (let i = 0; i < 20 && page.frames.some((f) => f.bounds.x === x && f.bounds.y === y); i++) {
    x += step
    y += step
  }
  return { x, y, width, height }
}

/** Add a frame on top (front). `bounds` defaults to defaultFrameRect. */
export function addFrame(project: ComicProject, pageId: string, bounds?: Rect, frame?: ComicFrame): FrameResult {
  let frameId = ''
  const next = mapPage(project, pageId, (page) => {
    const f = frame ?? createFrame(bounds ?? defaultFrameRect(project, page))
    frameId = f.id
    return { ...page, frames: [...page.frames, f] }
  })
  return { project: next, frameId }
}

/** Replace a frame (e.g. the result of a move/resize computed with core/geometry). */
export function updateFrame(project: ComicProject, pageId: string, frame: ComicFrame): ComicProject {
  return mapFrame(project, pageId, frame.id, () => frame)
}

/**
 * Delete a frame. Bubbles anchored to it become unanchored at their current page position
 * (center = content origin + (x, y); tail tip content → page coords).
 */
export function deleteFrame(project: ComicProject, pageId: string, frameId: string): ComicProject {
  return mapPage(project, pageId, (page) => {
    const frame = findFrame(page, frameId)
    if (!frame) throw new CommandError(`Frame ${frameId} not found`)
    return {
      ...page,
      frames: page.frames.filter((f) => f.id !== frameId),
      bubbles: page.bubbles.map((b) => (b.anchorFrameId === frameId ? unanchorBubble(b, frame) : b)),
    }
  })
}

/** Copy of a frame (art included, fresh ids) offset by one gutter, placed directly above it. */
export function duplicateFrame(project: ComicProject, pageId: string, frameId: string): FrameResult {
  let newFrameId = ''
  const next = mapPage(project, pageId, (page) => {
    const i = page.frames.findIndex((f) => f.id === frameId)
    if (i < 0) throw new CommandError(`Frame ${frameId} not found`)
    const copy = moveFrame(cloneFrameWithNewIds(page.frames[i]), FRAME_GUTTER_PX * 2, FRAME_GUTTER_PX * 2)
    newFrameId = copy.id
    const frames = page.frames.slice()
    frames.splice(i + 1, 0, copy)
    return { ...page, frames }
  })
  return { project: next, frameId: newFrameId }
}

function shiftFrame(project: ComicProject, pageId: string, frameId: string, by: 1 | -1): ComicProject {
  return mapPage(project, pageId, (page) => {
    const i = page.frames.findIndex((f) => f.id === frameId)
    if (i < 0) throw new CommandError(`Frame ${frameId} not found`)
    const j = i + by
    if (j < 0 || j >= page.frames.length) return page
    return { ...page, frames: moveItem(page.frames, i, j) }
  })
}

/** One step toward the front (later in the array). No-op if already front-most. */
export function bringFrameForward(project: ComicProject, pageId: string, frameId: string): ComicProject {
  return shiftFrame(project, pageId, frameId, 1)
}

/** One step toward the back. No-op if already back-most. */
export function sendFrameBackward(project: ComicProject, pageId: string, frameId: string): ComicProject {
  return shiftFrame(project, pageId, frameId, -1)
}

function frameHasArt(f: ComicFrame): boolean {
  return f.inkStrokes.length > 0 || f.fills.length > 0 || !!f.sketch.assetId
}

/**
 * Apply a frame template. Existing frames are reused in order (moved/resized; their content origin
 * stays at the same spot relative to the frame's top-left, so art travels with it), missing slots
 * get new frames, and surplus frames are removed only if they are empty (frames with art are kept).
 */
export function applyFrameTemplate(project: ComicProject, pageId: string, templateId: FrameTemplateId): ComicProject {
  return mapPage(project, pageId, (page) => {
    const rects = templateRects(templateId, project.pageConfig, page.layout)
    const frames: ComicFrame[] = []
    rects.forEach((r, i) => {
      const existing = page.frames[i]
      frames.push(existing ? { ...existing, bounds: { ...r } } : createFrame(r))
    })
    const surplus = page.frames.slice(rects.length)
    const kept = surplus.filter(frameHasArt)
    const removed = surplus.filter((f) => !frameHasArt(f))
    const bubbles = page.bubbles.map((b) => {
      const f = removed.find((x) => x.id === b.anchorFrameId)
      return f ? unanchorBubble(b, f) : b
    })
    return { ...page, frames: [...frames, ...kept], bubbles }
  })
}
