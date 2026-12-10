/** Shared helpers for project commands. Commands are pure: project in → new project out. */
import { newId } from '../ids'
import type { ComicFrame, ComicPage, ComicProject } from '../schema'

export class CommandError extends Error {}

export function pageIndexOf(project: ComicProject, pageId: string): number {
  const i = project.pages.findIndex((p) => p.id === pageId)
  if (i < 0) throw new CommandError(`Page ${pageId} not found`)
  return i
}

export function findPage(project: ComicProject, pageId: string): ComicPage | undefined {
  return project.pages.find((p) => p.id === pageId)
}

export function findFrame(page: ComicPage, frameId: string): ComicFrame | undefined {
  return page.frames.find((f) => f.id === frameId)
}

/** Find the page containing a frame. */
export function findFrameLocation(project: ComicProject, frameId: string): { page: ComicPage; frame: ComicFrame } | undefined {
  for (const page of project.pages) {
    const frame = findFrame(page, frameId)
    if (frame) return { page, frame }
  }
  return undefined
}

/** Replace one page by id (structural sharing for the rest). */
export function mapPage(project: ComicProject, pageId: string, fn: (page: ComicPage) => ComicPage): ComicProject {
  const i = pageIndexOf(project, pageId)
  const page = fn(project.pages[i])
  if (page === project.pages[i]) return project
  const pages = project.pages.slice()
  pages[i] = page
  return { ...project, pages }
}

/** Replace one frame by id on a page. */
export function mapFrame(project: ComicProject, pageId: string, frameId: string, fn: (frame: ComicFrame) => ComicFrame): ComicProject {
  return mapPage(project, pageId, (page) => {
    const i = page.frames.findIndex((f) => f.id === frameId)
    if (i < 0) throw new CommandError(`Frame ${frameId} not found`)
    const frame = fn(page.frames[i])
    if (frame === page.frames[i]) return page
    const frames = page.frames.slice()
    frames[i] = frame
    return { ...page, frames }
  })
}

/** Deep copy of a frame with fresh ids for the frame, its strokes and fills. */
export function cloneFrameWithNewIds(frame: ComicFrame, id = newId()): ComicFrame {
  const copy = structuredCloneJson(frame)
  copy.id = id
  for (const s of copy.inkStrokes) s.id = newId()
  for (const f of copy.fills) f.id = newId()
  return copy
}

/** Plain-JSON deep clone (project data is JSON by contract). */
export function structuredCloneJson<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T
}

export function moveItem<T>(arr: readonly T[], from: number, to: number): T[] {
  const out = arr.slice()
  const [item] = out.splice(from, 1)
  out.splice(Math.max(0, Math.min(out.length, to)), 0, item)
  return out
}
