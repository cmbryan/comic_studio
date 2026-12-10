/**
 * Editor actions: the verbs the UI and input layers call. Each combines a pure core command
 * (recorded as one undo step in the project store) with editor-state updates (selection,
 * navigation, camera). Nothing here touches the DOM except camera animation timing and the
 * background-image import.
 */
import * as cmd from '../../core/commands'
import { DEFAULT_BACKGROUND_COLOR } from '../../core/constants'
import { bleedRect } from '../../core/geometry'
import type { ComicPage, ComicProject, PageLayoutType } from '../../core/schema'
import type { FrameTemplateId } from '../../core/templates'
import { putAsset } from '../../storage'
import { animateCamera, pageFitCamera, rectFitCamera, setCamera } from './camera'
import { useEditorStore, type ToolId } from './editorStore'
import { commit, getProject, redo, undo, useProjectStore } from './projectStore'

// --- lookups ----------------------------------------------------------------------------------

export function currentPage(): ComicPage | undefined {
  const project = useProjectStore.getState().project
  const id = useEditorStore.getState().currentPageId
  return project?.pages.find((p) => p.id === id)
}

function requirePage(): ComicPage {
  const p = currentPage()
  if (!p) throw new Error('No current page')
  return p
}

// --- navigation & camera ------------------------------------------------------------------------

/** Show a page in Layout Mode, fitted to the viewport. */
export function goToPage(pageId: string, opts: { animate?: boolean } = {}): void {
  const page = useProjectStore.getState().project?.pages.find((p) => p.id === pageId)
  if (!page) return
  useEditorStore.setState({
    currentPageId: pageId,
    mode: 'layout',
    selectedFrameId: null,
    selectedBubbleId: null,
    activeFrameId: null,
    snapGuides: { xs: [], ys: [] },
  })
  fitCurrentPage(opts.animate ?? false)
}

export function fitCurrentPage(animate = false): Promise<void> {
  const page = currentPage()
  const cam = page && pageFitCamera(page)
  if (!cam) return Promise.resolve()
  if (animate) return animateCamera(cam)
  setCamera(cam)
  return Promise.resolve()
}

/** Zoom to Frame: 300ms eased pan/zoom so the frame fills ~85% of the viewport; enters Draw Mode. */
export function zoomToFrame(frameId: string): Promise<void> {
  const page = currentPage()
  const frame = page?.frames.find((f) => f.id === frameId)
  if (!frame) return Promise.resolve()
  useEditorStore.setState({ mode: 'draw', activeFrameId: frameId, selectedFrameId: frameId, snapGuides: { xs: [], ys: [] } })
  return animateCamera(rectFitCamera(frame.bounds))
}

/** Back to Full Page: Layout Mode, active frame stays selected, animated fit. */
export function backToFullPage(): Promise<void> {
  const { activeFrameId } = useEditorStore.getState()
  useEditorStore.setState({ mode: 'layout', activeFrameId: null, selectedFrameId: activeFrameId })
  return fitCurrentPage(true)
}

export function setTool(tool: ToolId): void {
  useEditorStore.setState({ tool })
}

// --- undo / redo --------------------------------------------------------------------------------

function afterHistoryJump(touchedPageId: string | null): void {
  const project = useProjectStore.getState().project
  if (!project) return
  const { currentPageId } = useEditorStore.getState()
  if (touchedPageId && touchedPageId !== currentPageId && project.pages.some((p) => p.id === touchedPageId)) {
    goToPage(touchedPageId)
  }
  sanitizeEditorState()
}

export function undoAction(): void {
  afterHistoryJump(undo())
}

export function redoAction(): void {
  afterHistoryJump(redo())
}

/**
 * Keep editor state consistent with the project (after undo/redo or any external change):
 * current page exists, selected/active frames exist on it.
 */
export function sanitizeEditorState(): void {
  const project = useProjectStore.getState().project
  if (!project || project.pages.length === 0) return
  const s = useEditorStore.getState()
  const page = project.pages.find((p) => p.id === s.currentPageId)
  if (!page) {
    goToPage(project.pages[0].id)
    return
  }
  const has = (id: string | null) => !!id && page.frames.some((f) => f.id === id)
  const patch: Partial<typeof s> = {}
  if (s.selectedFrameId && !has(s.selectedFrameId)) patch.selectedFrameId = null
  if (s.selectedBubbleId && !page.bubbles.some((b) => b.id === s.selectedBubbleId)) patch.selectedBubbleId = null
  if (s.mode === 'draw' && !has(s.activeFrameId)) {
    patch.mode = 'layout'
    patch.activeFrameId = null
  }
  if (Object.keys(patch).length) useEditorStore.setState(patch)
}

// --- pages ----------------------------------------------------------------------------------------

/** Add a page after the current one and go to it. */
export function addPageAction(layout: PageLayoutType): void {
  const project = getProject()
  const cur = useEditorStore.getState().currentPageId
  const index = Math.max(0, project.pages.findIndex((p) => p.id === cur)) + 1
  let newId = ''
  commit((p) => {
    const r = cmd.addPage(p, layout, index)
    newId = r.pageId
    return r.project
  }, cur)
  goToPage(newId)
}

export function deletePageAction(pageId: string): void {
  const project = getProject()
  if (project.pages.length <= 1) return
  const i = project.pages.findIndex((p) => p.id === pageId)
  const next = commit((p) => cmd.deletePage(p, pageId), pageId)
  if (useEditorStore.getState().currentPageId === pageId || !next.pages.some((p) => p.id === useEditorStore.getState().currentPageId)) {
    goToPage(next.pages[Math.min(i, next.pages.length - 1)].id)
  }
}

export function duplicatePageAction(pageId: string): void {
  let newId = ''
  commit((p) => {
    const r = cmd.duplicatePage(p, pageId)
    newId = r.pageId
    return r.project
  }, pageId)
  goToPage(newId)
}

export function movePageAction(from: number, to: number): void {
  const project = getProject()
  const pageId = project.pages[from]?.id ?? null
  commit((p) => cmd.movePage(p, from, to), pageId)
}

export function setBackgroundColor(pageId: string, color: string): void {
  commit((p) => cmd.setPageBackground(p, pageId, { type: 'solid', color }), pageId)
}

/**
 * Import an image file as the page background (covers trim + bleed). Large or non-JPEG/PNG images
 * are re-encoded to a JPEG just big enough to cover the bleed box at print resolution.
 */
export async function importBackgroundImage(pageId: string, file: Blob): Promise<void> {
  const project = getProject()
  const page = project.pages.find((p) => p.id === pageId)
  if (!page) return
  const cover = bleedRect(project.pageConfig, page.layout)
  const { blob, width, height } = await normalizeImage(file, cover.width, cover.height)
  const meta = await putAsset(blob, { widthPx: width, heightPx: height })
  commit((p) => {
    const withAsset = cmd.registerAsset(p, meta)
    const bg = p.pages.find((x) => x.id === pageId)?.background
    return cmd.setPageBackground(withAsset, pageId, { type: 'image', color: bg?.color ?? DEFAULT_BACKGROUND_COLOR, assetId: meta.id })
  }, pageId)
}

async function normalizeImage(file: Blob, coverW: number, coverH: number): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file)
  try {
    const scale = Math.min(1, Math.max(coverW / bmp.width, coverH / bmp.height))
    const okType = file.type === 'image/jpeg' || file.type === 'image/png'
    if (okType && scale === 1) return { blob: file, width: bmp.width, height: bmp.height }
    const width = Math.max(1, Math.round(bmp.width * scale))
    const height = Math.max(1, Math.round(bmp.height * scale))
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bmp, 0, 0, width, height)
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
    return { blob, width, height }
  } finally {
    bmp.close()
  }
}

// --- frames ---------------------------------------------------------------------------------------

export function selectFrame(frameId: string | null): void {
  useEditorStore.setState({ selectedFrameId: frameId, selectedBubbleId: null })
}

export function addFrameAction(): void {
  const page = requirePage()
  let frameId = ''
  commit((p) => {
    const r = cmd.addFrame(p, page.id)
    frameId = r.frameId
    return r.project
  }, page.id)
  selectFrame(frameId)
}

export function deleteFrameAction(frameId: string): void {
  const page = requirePage()
  commit((p) => cmd.deleteFrame(p, page.id, frameId), page.id)
  sanitizeEditorState()
}

export function duplicateFrameAction(frameId: string): void {
  const page = requirePage()
  let newId = ''
  commit((p) => {
    const r = cmd.duplicateFrame(p, page.id, frameId)
    newId = r.frameId
    return r.project
  }, page.id)
  selectFrame(newId)
}

export function bringForwardAction(frameId: string): void {
  const page = requirePage()
  commit((p) => cmd.bringFrameForward(p, page.id, frameId), page.id)
}

export function sendBackwardAction(frameId: string): void {
  const page = requirePage()
  commit((p) => cmd.sendFrameBackward(p, page.id, frameId), page.id)
}

export function applyTemplateAction(templateId: FrameTemplateId): void {
  const page = requirePage()
  commit((p) => cmd.applyFrameTemplate(p, page.id, templateId), page.id)
  sanitizeEditorState()
}

/** Open a project in the editor: first page, Layout Mode, fitted. */
export function openProjectInEditor(project: ComicProject): void {
  useEditorStore.setState({ currentPageId: project.pages[0]?.id ?? null, mode: 'layout', selectedFrameId: null, activeFrameId: null })
  fitCurrentPage(false)
}

