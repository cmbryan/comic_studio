/**
 * CONTRACT (owner: bubbles agent). Draw all bubbles of a page in PAGE coords (caller applied the
 * page→device transform; no clip). Resolves anchored bubbles via the page's frames. Fonts must be
 * loaded first (ensureFontsLoaded / loadFontsInWorker in render/fonts.ts).
 * Works with CanvasRenderingContext2D and OffscreenCanvasRenderingContext2D (print worker).
 */
import { layoutBubble, type BubbleLayout, type MeasureText } from '../core/bubbles/layout'
import { resolveBubble } from '../core/bubbles/position'
import { bubbleShape, type Polygon } from '../core/bubbles/shape'
import { BUBBLE_FILL, BUBBLE_OUTLINE_COLOR, BUBBLE_OUTLINE_PX, BUBBLE_TEXT_COLOR } from '../core/bubbles/style'
import type { BubbleElement, ComicPage } from '../core/schema'
import { fontsGeneration } from './fonts'
import type { Ctx2D } from './types'

const CACHE_LIMIT = 500
const layoutCache = new Map<string, BubbleLayout>()
let cacheGeneration = -1

/** measureText-backed measure function bound to a context (restores nothing; sets ctx.font). */
export function canvasMeasure(ctx: Ctx2D): MeasureText {
  let current = ''
  return (text, font) => {
    if (font !== current) {
      ctx.font = font
      current = font
    }
    return ctx.measureText(text).width
  }
}

/** Cached layout for a bubble, keyed by (variant, sizePreset, width, text). */
export function getBubbleLayout(ctx: Ctx2D, bubble: BubbleElement): BubbleLayout {
  if (cacheGeneration !== fontsGeneration()) {
    layoutCache.clear()
    cacheGeneration = fontsGeneration()
  }
  const key = `${bubble.variant}|${bubble.sizePreset}|${bubble.width}|${bubble.text}`
  let layout = layoutCache.get(key)
  if (!layout) {
    ctx.save()
    layout = layoutBubble(bubble, canvasMeasure(ctx))
    ctx.restore()
    if (layoutCache.size >= CACHE_LIMIT) layoutCache.clear()
    layoutCache.set(key, layout)
  }
  return layout
}

function tracePolygon(ctx: Ctx2D, poly: Polygon): void {
  ctx.moveTo(poly[0].x, poly[0].y)
  for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y)
  ctx.closePath()
}

/** Draw one bubble (shape + text) in page coords. */
export function drawBubble(ctx: Ctx2D, page: ComicPage, bubble: BubbleElement): void {
  const layout = getBubbleLayout(ctx, bubble)
  const { center, tailTip } = resolveBubble(page, bubble)
  const shape = bubbleShape(bubble.id, layout, center, tailTip)
  const parts = [...shape.body, ...shape.tail]

  ctx.save()
  // Outline: stroke every part at 2× width; filling afterwards hides the inner half and every
  // internal edge, leaving a single clean outline around the union (tail merges with body).
  ctx.beginPath()
  for (const p of parts) tracePolygon(ctx, p)
  ctx.strokeStyle = BUBBLE_OUTLINE_COLOR
  ctx.lineWidth = BUBBLE_OUTLINE_PX * 2
  ctx.lineJoin = layout.variant === 'caption' ? 'miter' : 'round'
  ctx.lineCap = 'round'
  ctx.stroke()
  // Fill each part on its own so winding never punches holes where parts overlap.
  ctx.fillStyle = BUBBLE_FILL[layout.variant]
  for (const p of parts) {
    ctx.beginPath()
    tracePolygon(ctx, p)
    ctx.fill()
  }

  ctx.font = layout.font
  ctx.fillStyle = BUBBLE_TEXT_COLOR
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  for (const line of layout.lines) {
    if (line.text) ctx.fillText(line.text, center.x, center.y + line.baselineY)
  }
  ctx.restore()
}

export function drawBubbles(ctx: Ctx2D, page: ComicPage): void {
  for (const b of page.bubbles) drawBubble(ctx, page, b)
}
