/**
 * Print export geometry (SPEC §5.12). Pure.
 *
 * An export "sheet" is one physical output page: a rect in PAGE coords (`pageRect`) rendered 1:1
 * (pxPerPageUnit = 1, page px are already print px at the project DPI) onto a canvas of the same
 * size, plus its PDF boxes in points (1pt = 1/72in, origin bottom-left; our boxes are vertically
 * symmetric so the flip never matters).
 *
 * - Single page: pageRect = trim + bleed on all sides. MediaBox = BleedBox = that; TrimBox inset
 *   by bleed.
 * - Spread (PDF): split at the gutter fold (x = widthPx) into two sheets with bleed on the OUTER
 *   edges only — left: left/top/bottom, right: right/top/bottom. Each is (width + bleed) wide.
 * - Spread (PNG): the whole spread, trim + bleed all round.
 */
import { bleedRect, trimRect } from '../geometry'
import type { ComicPage, ComicProject, PageConfig, PageLayoutType, Rect } from '../schema'

/** A PDF box in points: [x, y, width, height] from the MediaBox's bottom-left. */
export interface BoxPt {
  x: number
  y: number
  width: number
  height: number
}

export interface ExportSheet {
  /** Index of the source page in project.pages. */
  pageIndex: number
  /** Which part of the source page: whole page, or a spread half. */
  part: 'page' | 'left' | 'right'
  /** Area rendered, in PAGE coords (canvas px = page px, canvas origin = pageRect.x/y). */
  pageRect: Rect
  mediaBoxPt: BoxPt
  bleedBoxPt: BoxPt
  trimBoxPt: BoxPt
}

/** px at `dpi` → PDF points. */
export function pxToPt(px: number, dpi: number): number {
  return (px / dpi) * 72
}

function boxPt(r: Rect, dpi: number): BoxPt {
  return { x: pxToPt(r.x, dpi), y: pxToPt(r.y, dpi), width: pxToPt(r.width, dpi), height: pxToPt(r.height, dpi) }
}

/**
 * Sheet for `pageRect` (page coords) whose trim area is `trim` (page coords). Boxes are relative to
 * pageRect's top-left; vertical flip is irrelevant because top and bottom bleed are equal.
 */
function sheet(pageIndex: number, part: ExportSheet['part'], pageRect: Rect, trim: Rect, dpi: number): ExportSheet {
  const media = { x: 0, y: 0, width: pageRect.width, height: pageRect.height }
  const trimRel = { x: trim.x - pageRect.x, y: pageRect.y + pageRect.height - (trim.y + trim.height), width: trim.width, height: trim.height }
  return {
    pageIndex,
    part,
    pageRect,
    mediaBoxPt: boxPt(media, dpi),
    bleedBoxPt: boxPt(media, dpi),
    trimBoxPt: boxPt(trimRel, dpi),
  }
}

/** Whole page (single or spread), trim + bleed on all sides: the PNG export. */
export function wholePageSheet(cfg: PageConfig, layout: PageLayoutType, pageIndex = 0): ExportSheet {
  return sheet(pageIndex, 'page', bleedRect(cfg, layout), trimRect(cfg, layout), cfg.dpi)
}

/** PDF sheets of one page: singles → 1, spreads → 2 (split at the gutter, outer bleed only). */
export function pdfSheetsForPage(cfg: PageConfig, layout: PageLayoutType, pageIndex = 0): ExportSheet[] {
  if (layout === 'single') return [wholePageSheet(cfg, layout, pageIndex)]
  const { widthPx: w, heightPx: h, bleedPx: b, dpi } = cfg
  const left = { x: -b, y: -b, width: w + b, height: h + 2 * b }
  const right = { x: w, y: -b, width: w + b, height: h + 2 * b }
  return [
    sheet(pageIndex, 'left', left, { x: 0, y: 0, width: w, height: h }, dpi),
    sheet(pageIndex, 'right', right, { x: w, y: 0, width: w, height: h }, dpi),
  ]
}

/** All PDF sheets of a project, in reading order. */
export function pdfSheets(project: Pick<ComicProject, 'pageConfig' | 'pages'>): ExportSheet[] {
  return project.pages.flatMap((p, i) => pdfSheetsForPage(project.pageConfig, p.layout, i))
}

/** Canvas size (px) needed to render every sheet in `sheets` (max width × max height). */
export function maxSheetSize(sheets: readonly ExportSheet[]): { width: number; height: number } {
  let width = 1
  let height = 1
  for (const s of sheets) {
    width = Math.max(width, Math.ceil(s.pageRect.width))
    height = Math.max(height, Math.ceil(s.pageRect.height))
  }
  return { width, height }
}

/** Open-interval rect overlap (touching edges don't count). Used to skip frames outside a sheet. */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/** File-name-safe slug of a project title ("" → "comic"). */
export function fileSlug(title: string): string {
  const s = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 60)
  return s || 'comic'
}

/** `<title>-page-<n>.png` (n is 1-based). */
export function pngFilename(title: string, pageNumber: number): string {
  return `${fileSlug(title)}-page-${pageNumber}.png`
}

/** `<title>-print.pdf` */
export function pdfFilename(title: string): string {
  return `${fileSlug(title)}-print.pdf`
}

/** Number of PDF pages a project exports to (singles + 2 × spreads). */
export function pdfPageCount(pages: readonly Pick<ComicPage, 'layout'>[]): number {
  return pages.reduce((n, p) => n + (p.layout === 'spread' ? 2 : 1), 0)
}
