/**
 * Drag a rectangle over the scan (touch, pen, mouse via Pointer Events). Drag outside the selection to
 * draw a new one, inside to move it, corner handles to resize. `aspect` null = free rectangle.
 * All rects are in oriented scan px.
 */
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import type { Point, Rect } from '../../core/schema'
import {
  aspectRectFromDrag,
  cornerPoint,
  freeRectFromDrag,
  moveRect,
  oppositeCorner,
  type Corner,
  type Size,
} from '../../core/image/region'
import { useElementSize } from './useElementSize'

export interface RegionSelectorProps {
  preview: ImageBitmap
  /** Full oriented scan size (preview may be smaller) */
  image: Size
  rect: Rect
  aspect: number | null
  onChange(rect: Rect): void
}

/** Room around the scan so corner handles at the scan edge stay fully grabbable. */
const STAGE_PAD = 28
/** Smallest selection side, in screen px. */
const MIN_SIDE_SCREEN = 28
const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se']

type Drag =
  | { mode: 'draw'; pointerId: number; start: Point; startRect: Rect }
  | { mode: 'move'; pointerId: number; start: Point; startRect: Rect }
  | { mode: 'corner'; pointerId: number; corner: Corner; grab: Point; startRect: Rect }

export function RegionSelector({ preview, image, rect, aspect, onChange }: RegionSelectorProps) {
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drag = useRef<Drag | null>(null)
  const stage = useElementSize(stageRef)

  const scale = Math.max(1e-6, Math.min((stage.width - 2 * STAGE_PAD) / image.width, (stage.height - 2 * STAGE_PAD) / image.height))
  const dispW = image.width * scale
  const dispH = image.height * scale
  const left = (stage.width - dispW) / 2
  const top = (stage.height - dispH) / 2

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || dispW <= 0 || dispH <= 0) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(dispW * dpr)
    canvas.height = Math.round(dispH * dpr)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(preview, 0, 0, canvas.width, canvas.height)
  }, [preview, dispW, dispH])

  const toImage = (e: { clientX: number; clientY: number }): Point => {
    const box = stageRef.current!.getBoundingClientRect()
    return { x: (e.clientX - box.left - left) / scale, y: (e.clientY - box.top - top) / scale }
  }
  const minSide = MIN_SIDE_SCREEN / scale
  const big = (r: Rect) => r.width >= minSide && r.height >= minSide
  const fromDrag = (anchor: Point, p: Point) =>
    aspect ? aspectRectFromDrag(anchor, p, aspect, image) : freeRectFromDrag(anchor, p, image)

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return
    const target = e.target as HTMLElement
    const corner = target.closest<HTMLElement>('[data-corner]')?.dataset.corner as Corner | undefined
    const p = toImage(e)
    if (corner) {
      const c = cornerPoint(rect, corner)
      drag.current = { mode: 'corner', pointerId: e.pointerId, corner, grab: { x: c.x - p.x, y: c.y - p.y }, startRect: rect }
    } else if (target.closest('[data-part="selection"]')) {
      drag.current = { mode: 'move', pointerId: e.pointerId, start: p, startRect: rect }
    } else {
      drag.current = { mode: 'draw', pointerId: e.pointerId, start: p, startRect: rect }
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    e.preventDefault()
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    const p = toImage(e)
    if (d.mode === 'move') {
      onChange(moveRect(d.startRect, p.x - d.start.x, p.y - d.start.y, image))
    } else if (d.mode === 'corner') {
      const next = fromDrag(oppositeCorner(d.startRect, d.corner), { x: p.x + d.grab.x, y: p.y + d.grab.y })
      if (big(next)) onChange(next)
    } else {
      onChange(fromDrag(d.start, p))
    }
  }

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    drag.current = null
    if (d.mode === 'draw' && !big(rect)) onChange(d.startRect) // a tap or tiny drag keeps the old selection
  }

  const sel = { left: left + rect.x * scale, top: top + rect.y * scale, width: rect.width * scale, height: rect.height * scale }

  return (
    <div
      ref={stageRef}
      className="region-stage"
      data-testid="region-stage"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
    >
      <canvas ref={canvasRef} className="region-scan" style={{ left, top, width: dispW, height: dispH }} />
      <div className="region-clip" style={{ left, top, width: dispW, height: dispH }}>
        <div
          className="region-dim"
          style={{ left: sel.left - left, top: sel.top - top, width: sel.width, height: sel.height }}
        />
      </div>
      <div
        className="region-selection"
        data-part="selection"
        data-testid="region-selection"
        style={sel}
        aria-label="Selected area. Drag to move."
      >
        <span className="region-thirds" aria-hidden />
        {CORNERS.map((c) => (
          <span key={c} className={`region-handle region-handle-${c}`} data-corner={c} data-testid={`handle-${c}`} />
        ))}
      </div>
    </div>
  )
}
