import { describe, expect, it } from 'vitest'
import { PAGE_PRESETS } from '../constants'
import { createPage, createPageConfig } from '../factories'
import { fileSlug, maxSheetSize, pdfFilename, pdfPageCount, pdfSheets, pdfSheetsForPage, pngFilename, pxToPt, rectsOverlap, wholePageSheet } from './index'

const a4 = PAGE_PRESETS.find((p) => p.id === 'a4-portrait')!
const cfg = createPageConfig({ widthPx: a4.widthPx, heightPx: a4.heightPx, bleedPx: 38, dpi: 300 })
const pt = (px: number) => (px / 300) * 72

describe('pxToPt', () => {
  it('converts px at dpi to points', () => {
    expect(pxToPt(300, 300)).toBe(72)
    expect(pxToPt(38, 300)).toBeCloseTo(9.12)
    expect(pxToPt(150, 150)).toBe(72)
    expect(pxToPt(2480, 300)).toBeCloseTo(595.2) // A4 width ≈ 595pt
  })
})

describe('single page sheet', () => {
  const s = wholePageSheet(cfg, 'single')

  it('renders trim + bleed: A4 = 2556 × 3584 px', () => {
    expect(a4.widthPx).toBe(2480)
    expect(a4.heightPx).toBe(3508)
    expect(s.pageRect).toEqual({ x: -38, y: -38, width: 2556, height: 3584 })
  })

  it('MediaBox = BleedBox = trim + bleed; TrimBox inset by bleed', () => {
    expect(s.mediaBoxPt).toEqual({ x: 0, y: 0, width: pt(2556), height: pt(3584) })
    expect(s.bleedBoxPt).toEqual(s.mediaBoxPt)
    expect(s.trimBoxPt.x).toBeCloseTo(pt(38))
    expect(s.trimBoxPt.y).toBeCloseTo(pt(38))
    expect(s.trimBoxPt.width).toBeCloseTo(pt(2480))
    expect(s.trimBoxPt.height).toBeCloseTo(pt(3508))
  })

  it('PDF single page = 1 sheet identical to the PNG sheet', () => {
    expect(pdfSheetsForPage(cfg, 'single', 3)).toEqual([{ ...s, pageIndex: 3 }])
  })
})

describe('spread', () => {
  it('PNG: whole spread with bleed all round', () => {
    const s = wholePageSheet(cfg, 'spread')
    expect(s.pageRect).toEqual({ x: -38, y: -38, width: 2 * 2480 + 76, height: 3584 })
    expect(s.trimBoxPt.x).toBeCloseTo(pt(38))
    expect(s.trimBoxPt.width).toBeCloseTo(pt(4960))
  })

  const [left, right] = pdfSheetsForPage(cfg, 'spread', 2)

  it('PDF: splits at the gutter into two sheets', () => {
    expect(pdfSheetsForPage(cfg, 'spread')).toHaveLength(2)
    expect(left.part).toBe('left')
    expect(right.part).toBe('right')
    expect(left.pageIndex).toBe(2)
    expect(right.pageIndex).toBe(2)
  })

  it('left half: bleed on left/top/bottom only, ends exactly at the fold', () => {
    expect(left.pageRect).toEqual({ x: -38, y: -38, width: 2480 + 38, height: 3584 })
    expect(left.pageRect.x + left.pageRect.width).toBe(2480)
    expect(left.mediaBoxPt).toEqual({ x: 0, y: 0, width: pt(2518), height: pt(3584) })
    expect(left.bleedBoxPt).toEqual(left.mediaBoxPt)
    expect(left.trimBoxPt.x).toBeCloseTo(pt(38)) // bleed on the outer (left) edge
    expect(left.trimBoxPt.x + left.trimBoxPt.width).toBeCloseTo(left.mediaBoxPt.width) // none at the gutter
    expect(left.trimBoxPt.y).toBeCloseTo(pt(38))
    expect(left.trimBoxPt.height).toBeCloseTo(pt(3508))
  })

  it('right half: starts exactly at the fold, bleed on right/top/bottom only', () => {
    expect(right.pageRect).toEqual({ x: 2480, y: -38, width: 2480 + 38, height: 3584 })
    expect(right.mediaBoxPt).toEqual(left.mediaBoxPt)
    expect(right.trimBoxPt.x).toBe(0) // none at the gutter
    expect(right.trimBoxPt.width).toBeCloseTo(pt(2480))
    expect(right.mediaBoxPt.width - (right.trimBoxPt.x + right.trimBoxPt.width)).toBeCloseTo(pt(38))
    expect(right.trimBoxPt.y).toBeCloseTo(pt(38))
  })

  it('halves tile the spread bleed box with no gap or overlap (art continuous)', () => {
    const whole = wholePageSheet(cfg, 'spread').pageRect
    expect(left.pageRect.x).toBe(whole.x)
    expect(left.pageRect.x + left.pageRect.width).toBe(right.pageRect.x)
    expect(right.pageRect.x + right.pageRect.width).toBe(whole.x + whole.width)
  })

  it('uses the project dpi', () => {
    const c150 = createPageConfig({ widthPx: 1240, heightPx: 1754, bleedPx: 19, dpi: 150 })
    const [l] = pdfSheetsForPage(c150, 'spread')
    expect(l.mediaBoxPt.width).toBeCloseTo(((1240 + 19) / 150) * 72)
  })
})

describe('project sheets', () => {
  const pages = [createPage('single'), createPage('spread'), createPage('single')]
  const sheets = pdfSheets({ pageConfig: cfg, pages })

  it('count = singles + 2 × spreads, in reading order', () => {
    expect(sheets).toHaveLength(4)
    expect(pdfPageCount(pages)).toBe(4)
    expect(sheets.map((s) => `${s.pageIndex}${s.part}`)).toEqual(['0page', '1left', '1right', '2page'])
  })

  it('max sheet size fits every sheet', () => {
    expect(maxSheetSize(sheets)).toEqual({ width: 2556, height: 3584 })
    expect(maxSheetSize([])).toEqual({ width: 1, height: 1 })
  })
})

describe('helpers', () => {
  it('rectsOverlap', () => {
    const r = { x: 0, y: 0, width: 10, height: 10 }
    expect(rectsOverlap(r, { x: 5, y: 5, width: 10, height: 10 })).toBe(true)
    expect(rectsOverlap(r, { x: 10, y: 0, width: 10, height: 10 })).toBe(false)
    expect(rectsOverlap(r, { x: -5, y: -5, width: 3, height: 3 })).toBe(false)
  })

  it('file names', () => {
    expect(fileSlug('My Cool Comic!')).toBe('my-cool-comic')
    expect(fileSlug('Ünïcödé — test')).toBe('unicode-test')
    expect(fileSlug('  ')).toBe('comic')
    expect(pngFilename('Dev Comic', 3)).toBe('dev-comic-page-3.png')
    expect(pdfFilename('Dev Comic')).toBe('dev-comic-print.pdf')
  })
})
