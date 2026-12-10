/**
 * Bubble commands (SPEC §4 schema rules, §5.9). Pure: project in → new project out.
 * Positions passed in are PAGE coords; anchoring converts to the stored representation
 * (core/bubbles/position.ts).
 */
import { autoAnchorBubble, resolveBubble, setBubblePagePosition } from '../bubbles/position'
import { createBubble } from '../factories'
import type { BubbleElement, BubbleSizePreset, BubbleVariant, ComicPage, ComicProject, Point } from '../schema'
import { CommandError, mapPage } from './util'

export interface BubbleResult {
  project: ComicProject
  bubbleId: string
}

/** Default tail offset from the bubble center (page px): down-left, clear of a one-line body. */
export const DEFAULT_TAIL_OFFSET: Readonly<Point> = { x: -150, y: 290 }

export function defaultTailTip(center: Point): Point {
  return { x: center.x + DEFAULT_TAIL_OFFSET.x, y: center.y + DEFAULT_TAIL_OFFSET.y }
}

export function findBubble(page: ComicPage, bubbleId: string): BubbleElement | undefined {
  return page.bubbles.find((b) => b.id === bubbleId)
}

/** Replace one bubble by id via fn(page, bubble). */
export function mapBubble(
  project: ComicProject,
  pageId: string,
  bubbleId: string,
  fn: (bubble: BubbleElement, page: ComicPage) => BubbleElement,
): ComicProject {
  return mapPage(project, pageId, (page) => {
    const i = page.bubbles.findIndex((b) => b.id === bubbleId)
    if (i < 0) throw new CommandError(`Bubble ${bubbleId} not found`)
    const next = fn(page.bubbles[i], page)
    if (next === page.bubbles[i]) return page
    const bubbles = page.bubbles.slice()
    bubbles[i] = next
    return { ...page, bubbles }
  })
}

/**
 * Add a bubble centered at `center` (page coords), on top of the others. Tail defaults to
 * down-left (none for captions). Auto-anchored to the topmost frame containing the center.
 */
export function addBubble(
  project: ComicProject,
  pageId: string,
  variant: BubbleVariant,
  center: Point,
  opts: { text?: string; width?: number; sizePreset?: BubbleSizePreset; tailTip?: Point | null } = {},
): BubbleResult {
  let bubbleId = ''
  const next = mapPage(project, pageId, (page) => {
    const tailTip = variant === 'caption' ? null : opts.tailTip === undefined ? defaultTailTip(center) : opts.tailTip
    const raw = createBubble(variant, center, { text: opts.text, width: opts.width, tailTip })
    if (opts.sizePreset) raw.sizePreset = opts.sizePreset
    const bubble = autoAnchorBubble(page, raw)
    bubbleId = bubble.id
    return { ...page, bubbles: [...page.bubbles, bubble] }
  })
  return { project: next, bubbleId }
}

export function deleteBubble(project: ComicProject, pageId: string, bubbleId: string): ComicProject {
  return mapPage(project, pageId, (page) => {
    if (!findBubble(page, bubbleId)) throw new CommandError(`Bubble ${bubbleId} not found`)
    return { ...page, bubbles: page.bubbles.filter((b) => b.id !== bubbleId) }
  })
}

/**
 * Move a bubble so its center is at `center` (page coords). The tail tip moves by the same delta
 * (the whole bubble moves). Anchoring is unchanged: call dropBubble when the drag ends.
 */
export function moveBubble(project: ComicProject, pageId: string, bubbleId: string, center: Point): ComicProject {
  return mapBubble(project, pageId, bubbleId, (b, page) => {
    const cur = resolveBubble(page, b)
    const dx = center.x - cur.center.x
    const dy = center.y - cur.center.y
    if (dx === 0 && dy === 0) return b
    const tailTip = cur.tailTip ? { x: cur.tailTip.x + dx, y: cur.tailTip.y + dy } : null
    return setBubblePagePosition(page, b, { center, tailTip })
  })
}

/** Auto-anchor rule after a drop: anchor to the topmost frame containing the center, else unanchor. */
export function dropBubble(project: ComicProject, pageId: string, bubbleId: string): ComicProject {
  return mapBubble(project, pageId, bubbleId, (b, page) => autoAnchorBubble(page, b))
}

/** Aim the tail at `tip` (page coords). Ignored for captions. */
export function setBubbleTail(project: ComicProject, pageId: string, bubbleId: string, tip: Point | null): ComicProject {
  return mapBubble(project, pageId, bubbleId, (b, page) => (b.variant === 'caption' ? b : setBubblePagePosition(page, b, { tailTip: tip })))
}

export function setBubbleWidth(project: ComicProject, pageId: string, bubbleId: string, width: number): ComicProject {
  const w = Math.max(1, Math.round(width))
  return mapBubble(project, pageId, bubbleId, (b) => (b.width === w ? b : { ...b, width: w }))
}

export function setBubbleText(project: ComicProject, pageId: string, bubbleId: string, text: string): ComicProject {
  return mapBubble(project, pageId, bubbleId, (b) => (b.text === text ? b : { ...b, text }))
}

export function setBubbleSize(project: ComicProject, pageId: string, bubbleId: string, sizePreset: BubbleSizePreset): ComicProject {
  return mapBubble(project, pageId, bubbleId, (b) => (b.sizePreset === sizePreset ? b : { ...b, sizePreset }))
}

/**
 * Change the variant. Becoming a caption drops the tail; leaving caption gets the default
 * down-left tail.
 */
export function setBubbleVariant(project: ComicProject, pageId: string, bubbleId: string, variant: BubbleVariant): ComicProject {
  return mapBubble(project, pageId, bubbleId, (b, page) => {
    if (b.variant === variant) return b
    if (variant === 'caption') return { ...b, variant, tailTip: null }
    if (b.variant !== 'caption') return { ...b, variant }
    const { center } = resolveBubble(page, b)
    return setBubblePagePosition(page, { ...b, variant }, { tailTip: defaultTailTip(center) })
  })
}
