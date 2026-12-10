/**
 * Frame templates (SPEC §5.3): laid out inside the safe area with FRAME_GUTTER_PX gutters.
 * Spreads get the template applied to each half (each physical page) independently.
 */
import { FRAME_GUTTER_PX } from './constants'
import { safeRects } from './geometry'
import type { PageConfig, PageLayoutType, Rect } from './schema'

export type FrameTemplateId = 'one' | 'two-row' | 'three-row' | 'grid-2x2' | 'two-plus-one'

export interface FrameTemplate {
  id: FrameTemplateId
  label: string
  /** Rows of columns, e.g. [2, 1] = two panels on top, one wide panel below. */
  rows: readonly number[]
}

export const FRAME_TEMPLATES: readonly FrameTemplate[] = [
  { id: 'one', label: '1 panel', rows: [1] },
  { id: 'two-row', label: '2 rows', rows: [1, 1] },
  { id: 'three-row', label: '3 rows', rows: [1, 1, 1] },
  { id: 'grid-2x2', label: '2 × 2', rows: [2, 2] },
  { id: 'two-plus-one', label: '2 + 1', rows: [2, 1] },
]

/** Split [start, start+length] into n cells separated by `gutter`, on integer px. */
function split(start: number, length: number, n: number, gutter: number): Array<[number, number]> {
  const cell = (length - gutter * (n - 1)) / n
  const out: Array<[number, number]> = []
  for (let i = 0; i < n; i++) {
    const a = Math.round(start + i * (cell + gutter))
    const b = Math.round(start + i * (cell + gutter) + cell)
    out.push([a, b - a])
  }
  return out
}

/** Frame rects for a template in one area. */
export function layoutRows(area: Rect, rows: readonly number[], gutter = FRAME_GUTTER_PX): Rect[] {
  const rects: Rect[] = []
  const rowSpans = split(area.y, area.height, rows.length, gutter)
  rows.forEach((cols, r) => {
    const [y, height] = rowSpans[r]
    for (const [x, width] of split(area.x, area.width, cols, gutter)) rects.push({ x, y, width, height })
  })
  return rects
}

/** Frame rects (page coords, back-to-front reading order) for a template on a page. */
export function templateRects(id: FrameTemplateId, config: PageConfig, layout: PageLayoutType, gutter = FRAME_GUTTER_PX): Rect[] {
  const t = FRAME_TEMPLATES.find((x) => x.id === id)
  if (!t) throw new Error(`Unknown frame template ${id}`)
  return safeRects(config, layout).flatMap((area) => layoutRows(area, t.rows, gutter))
}
