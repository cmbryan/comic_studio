/** Page commands (SPEC §5.2). Pure: project in → new project out. */
import { createPage } from '../factories'
import { newId } from '../ids'
import type { AssetMeta, ComicPage, ComicProject, PageLayoutType } from '../schema'
import { cloneFrameWithNewIds, CommandError, mapPage, moveItem, pageIndexOf, structuredCloneJson } from './util'

export interface PageResult {
  project: ComicProject
  pageId: string
}

/** Insert a new empty page at `index` (default: end). */
export function addPage(project: ComicProject, layout: PageLayoutType, index = project.pages.length, page: ComicPage = createPage(layout)): PageResult {
  const pages = project.pages.slice()
  pages.splice(Math.max(0, Math.min(pages.length, index)), 0, page)
  return { project: { ...project, pages }, pageId: page.id }
}

/** Remove a page. The last remaining page cannot be deleted. */
export function deletePage(project: ComicProject, pageId: string): ComicProject {
  const i = pageIndexOf(project, pageId)
  if (project.pages.length <= 1) throw new CommandError('Cannot delete the only page')
  return { ...project, pages: project.pages.filter((_, j) => j !== i) }
}

/** Deep copy (fresh ids, anchors remapped) inserted right after the original. */
export function duplicatePage(project: ComicProject, pageId: string): PageResult {
  const i = pageIndexOf(project, pageId)
  const src = project.pages[i]
  const idMap = new Map<string, string>()
  const frames = src.frames.map((f) => {
    const copy = cloneFrameWithNewIds(f)
    idMap.set(f.id, copy.id)
    return copy
  })
  const bubbles = structuredCloneJson(src.bubbles).map((b) => ({
    ...b,
    id: newId(),
    anchorFrameId: b.anchorFrameId ? (idMap.get(b.anchorFrameId) ?? null) : b.anchorFrameId,
  }))
  const copy: ComicPage = { ...structuredCloneJson(src), id: newId(), frames, bubbles }
  return addPage(project, src.layout, i + 1, copy)
}

/** Move the page at `from` so it ends up at index `to`. */
export function movePage(project: ComicProject, from: number, to: number): ComicProject {
  if (from < 0 || from >= project.pages.length) throw new CommandError(`Bad page index ${from}`)
  if (from === to) return project
  return { ...project, pages: moveItem(project.pages, from, to) }
}

export function setPageBackground(project: ComicProject, pageId: string, background: ComicPage['background']): ComicProject {
  return mapPage(project, pageId, (page) => ({ ...page, background: { ...background } }))
}

/** Add (or refresh) an asset registry entry. */
export function registerAsset(project: ComicProject, meta: AssetMeta): ComicProject {
  return { ...project, assets: { ...project.assets, [meta.id]: { ...meta } } }
}
