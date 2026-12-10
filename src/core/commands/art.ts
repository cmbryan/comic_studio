/**
 * Frame art commands (SPEC §5.7, §5.8): ink strokes and fill actions. Pure: project in → new project
 * out. Each call is meant to be one undo step (one stroke, one eraser drag, one bucket tap).
 * No-ops return the input project unchanged (so the store records no history entry).
 */
import type { ComicProject, FillAction, InkStroke } from '../schema'
import { mapFrame } from './util'

/** Append a committed stroke (frame content coords) on top of the frame's ink. */
export function addInkStroke(project: ComicProject, pageId: string, frameId: string, stroke: InkStroke): ComicProject {
  return mapFrame(project, pageId, frameId, (f) => ({ ...f, inkStrokes: [...f.inkStrokes, stroke] }))
}

/** Remove strokes by id (stroke eraser). Unknown ids are ignored; none removed → same project. */
export function removeInkStrokes(project: ComicProject, pageId: string, frameId: string, strokeIds: Iterable<string>): ComicProject {
  const ids = new Set(strokeIds)
  if (ids.size === 0) return project
  return mapFrame(project, pageId, frameId, (f) => {
    const kept = f.inkStrokes.filter((s) => !ids.has(s.id))
    return kept.length === f.inkStrokes.length ? f : { ...f, inkStrokes: kept }
  })
}

/** Append a fill action (bucket tap). Later actions recolor earlier ones in the same region. */
export function addFillAction(project: ComicProject, pageId: string, frameId: string, fill: FillAction): ComicProject {
  return mapFrame(project, pageId, frameId, (f) => ({ ...f, fills: [...f.fills, fill] }))
}

/** Remove fill actions by id (fill eraser). None removed → same project. */
export function removeFillActions(project: ComicProject, pageId: string, frameId: string, fillIds: Iterable<string>): ComicProject {
  const ids = new Set(fillIds)
  if (ids.size === 0) return project
  return mapFrame(project, pageId, frameId, (f) => {
    const kept = f.fills.filter((a) => !ids.has(a.id))
    return kept.length === f.fills.length ? f : { ...f, fills: kept }
  })
}
