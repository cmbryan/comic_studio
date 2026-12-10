/**
 * Print export worker (SPEC §5.12). Client: render/exportClient.ts (one short-lived worker per
 * export; cancel = terminate, which frees everything).
 *
 * - 'png': one page (singles and whole spreads), trim + bleed, encoded with convertToBlob.
 * - 'pdf': every page via core/export sheets (spreads split at the gutter, outer bleed only), one
 *   sheet at a time: render → JPEG → embed in pdf-lib → drop. Only one page canvas and one decoded
 *   background image exist at a time; pdf-lib keeps the encoded JPEG bytes.
 */
import { PDFDocument } from 'pdf-lib'
import { pdfSheets, wholePageSheet, type ExportSheet } from '../core/export'
import type { ComicProject } from '../core/schema'
import { loadFontsInWorker } from '../render/fonts'
import { createPrintRenderer, type PrintRenderer } from '../render/printRender'

/** Encoded JPEG quality for PDF pages: visually lossless for flat color + ink at 300 DPI. */
export const PDF_JPEG_QUALITY = 0.92

export type ExportWorkerRequest =
  | { type: 'png'; project: ComicProject; pageIndex: number; assets: Record<string, Blob> }
  | { type: 'pdf'; project: ComicProject; assets: Record<string, Blob> }

export type ExportWorkerResponse =
  | { type: 'progress'; done: number; total: number }
  | { type: 'png'; blob: Blob; width: number; height: number; ms: number }
  | { type: 'pdf'; bytes: ArrayBuffer; pageCount: number; ms: number; renderMs: number; encodeMs: number }
  | { type: 'error'; message: string }

const post = (res: ExportWorkerResponse, transfer: Transferable[] = []) => self.postMessage(res, { transfer })

/** Decoded background of the page being rendered (kept across the two halves of a spread). */
interface Decoded {
  pageIndex: number
  images: Map<string, ImageBitmap>
}

async function decodeBackground(project: ComicProject, pageIndex: number, assets: Record<string, Blob>): Promise<Decoded> {
  const images = new Map<string, ImageBitmap>()
  const bg = project.pages[pageIndex].background
  if (bg.type === 'image' && bg.assetId && assets[bg.assetId]) {
    try {
      images.set(bg.assetId, await createImageBitmap(assets[bg.assetId]))
    } catch {
      // undecodable asset: background color only (same as on screen)
    }
  }
  return { pageIndex, images }
}

function closeDecoded(d: Decoded | undefined): void {
  for (const img of d?.images.values() ?? []) img.close()
}

async function renderSheets(
  project: ComicProject,
  sheets: readonly ExportSheet[],
  assets: Record<string, Blob>,
  each: (renderer: PrintRenderer, sheet: ExportSheet, index: number) => Promise<void>,
  timing = { renderMs: 0, encodeMs: 0 },
): Promise<void> {
  await loadFontsInWorker()
  const renderer = createPrintRenderer()
  let decoded: Decoded | undefined
  try {
    for (let i = 0; i < sheets.length; i++) {
      const sheet = sheets[i]
      if (decoded?.pageIndex !== sheet.pageIndex) {
        closeDecoded(decoded)
        decoded = await decodeBackground(project, sheet.pageIndex, assets)
      }
      const images = decoded.images
      const t0 = performance.now()
      renderer.renderSheet(project, project.pages[sheet.pageIndex], sheet, (id) => images.get(id))
      const t1 = performance.now()
      await each(renderer, sheet, i)
      timing.renderMs += t1 - t0
      timing.encodeMs += performance.now() - t1
    }
  } finally {
    closeDecoded(decoded)
    renderer.release()
  }
}

async function exportPng(project: ComicProject, pageIndex: number, assets: Record<string, Blob>): Promise<void> {
  const t0 = performance.now()
  const page = project.pages[pageIndex]
  if (!page) throw new Error(`No page ${pageIndex + 1}`)
  const sheet = wholePageSheet(project.pageConfig, page.layout, pageIndex)
  let result: { blob: Blob; width: number; height: number } | undefined
  await renderSheets(project, [sheet], assets, async (r) => {
    result = { blob: await r.canvas.convertToBlob({ type: 'image/png' }), width: r.canvas.width, height: r.canvas.height }
  })
  post({ type: 'png', ...result!, ms: performance.now() - t0 })
}

async function exportPdf(project: ComicProject, assets: Record<string, Blob>): Promise<void> {
  const t0 = performance.now()
  const sheets = pdfSheets(project)
  if (sheets.length === 0) throw new Error('This comic has no pages')
  const pdf = await PDFDocument.create()
  pdf.setTitle(project.title)
  pdf.setCreator('Comic Studio')
  pdf.setProducer('Comic Studio (pdf-lib)')
  const now = new Date()
  pdf.setCreationDate(now)
  pdf.setModificationDate(now)

  post({ type: 'progress', done: 0, total: sheets.length })
  const timing = { renderMs: 0, encodeMs: 0 }
  await renderSheets(project, sheets, assets, async (r, sheet, i) => {
    const jpeg = await r.canvas.convertToBlob({ type: 'image/jpeg', quality: PDF_JPEG_QUALITY })
    const image = await pdf.embedJpg(await jpeg.arrayBuffer())
    const m = sheet.mediaBoxPt
    const p = pdf.addPage([m.width, m.height])
    p.drawImage(image, { x: 0, y: 0, width: m.width, height: m.height })
    p.setBleedBox(sheet.bleedBoxPt.x, sheet.bleedBoxPt.y, sheet.bleedBoxPt.width, sheet.bleedBoxPt.height)
    p.setTrimBox(sheet.trimBoxPt.x, sheet.trimBoxPt.y, sheet.trimBoxPt.width, sheet.trimBoxPt.height)
    post({ type: 'progress', done: i + 1, total: sheets.length })
  }, timing)
  const bytes = await pdf.save()
  const buf = bytes.buffer.byteLength === bytes.byteLength ? (bytes.buffer as ArrayBuffer) : bytes.slice().buffer
  post({ type: 'pdf', bytes: buf, pageCount: sheets.length, ms: performance.now() - t0, ...timing }, [buf])
}

self.onmessage = async (ev: MessageEvent<ExportWorkerRequest>) => {
  const req = ev.data
  try {
    if (req.type === 'png') await exportPng(req.project, req.pageIndex, req.assets)
    else await exportPdf(req.project, req.assets)
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) })
  }
}
