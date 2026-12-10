import { describe, expect, it, vi } from 'vitest'
import { computeFillRaster } from '../core/fill'
import { boxWithGap, fillAt } from '../core/fill/testShapes'
import { createFrame } from '../core/factories'
import type { ComicFrame } from '../core/schema'
import type { FillWorkerRequest, FillWorkerResponse } from '../workers/fill.worker'
import { createFillRasterCache, quantizeDensity, type FillWorkerPort } from './fillCache'

/** Fake worker: queues requests; `flush()` runs them through the real core algorithm. */
function fakeWorker() {
  const queue: FillWorkerRequest[] = []
  const port: FillWorkerPort & { flush(): void; queue: FillWorkerRequest[] } = {
    queue,
    onmessage: null,
    onerror: null,
    postMessage(req) {
      queue.push(req)
    },
    flush() {
      while (queue.length) {
        const req = queue.shift()!
        const r = computeFillRaster(req.frame, req.pxPerPageUnit)
        const image = { width: r.width, height: r.height, close: vi.fn(), data: r.data } as unknown as ImageBitmap
        const res: FillWorkerResponse = { id: req.id, ok: true, image, width: r.width, height: r.height, pageRect: r.pageRect, ms: 0 }
        port.onmessage?.({ data: res })
      }
    },
  }
  return port
}

function frameWithFill(): ComicFrame {
  const f = createFrame({ x: 100, y: 100, width: 400, height: 400 })
  return { ...f, inkStrokes: boxWithGap({ x: 100, y: 100, width: 200, height: 200 }, 0), fills: [fillAt({ x: 200, y: 200 }, '#ff0000')] }
}

describe('quantizeDensity', () => {
  it('uses 0.5 for screen densities and 1 only when zoomed in on a small enough frame', () => {
    expect(quantizeDensity(0.1, { width: 100, height: 100 })).toBe(0.5)
    expect(quantizeDensity(0.6, { width: 100, height: 100 })).toBe(0.5)
    expect(quantizeDensity(0.8, { width: 100, height: 100 })).toBe(1)
    expect(quantizeDensity(5, { width: 100, height: 100 })).toBe(1)
    expect(quantizeDensity(2, { width: 2480, height: 3508 })).toBe(0.5) // 8.7M px at d=1: too big
  })
})

describe('fill raster cache', () => {
  it('returns undefined without a job when the frame has no fills', () => {
    const w = fakeWorker()
    const c = createFillRasterCache(() => w)
    expect(c.getFillRaster(createFrame({ x: 0, y: 0, width: 100, height: 100 }), 0.5)).toBeUndefined()
    expect(w.queue).toHaveLength(0)
  })

  it('schedules once, returns stale until ready, notifies, then serves the fresh raster', () => {
    const w = fakeWorker()
    const c = createFillRasterCache(() => w)
    const cb = vi.fn()
    c.onFillRasterUpdate(cb)
    const frame = frameWithFill()
    expect(c.getFillRaster(frame, 0.5)).toBeUndefined()
    expect(c.getFillRaster(frame, 0.5)).toBeUndefined()
    expect(w.queue).toHaveLength(1)
    w.flush()
    expect(cb).toHaveBeenCalledTimes(1)
    const r = c.getFillRaster(frame, 0.5)!
    expect(r.pageRect).toEqual({ x: 100, y: 100, width: 400, height: 400 })
    expect(w.queue).toHaveLength(0)
    // Same density bucket → no new job.
    c.getFillRaster(frame, 0.3)
    expect(w.queue).toHaveLength(0)
  })

  it('coalesces changes during an in-flight job into one follow-up job with the latest inputs', () => {
    const w = fakeWorker()
    const c = createFillRasterCache(() => w)
    const f0 = frameWithFill()
    c.getFillRaster(f0, 0.5)
    const f1 = { ...f0, fills: [...f0.fills, fillAt({ x: 350, y: 350 }, '#00ff00')] }
    const f2 = { ...f1, fills: [...f1.fills, fillAt({ x: 10, y: 10 }, '#0000ff')] }
    c.getFillRaster(f1, 0.5)
    c.getFillRaster(f2, 0.5)
    expect(w.queue).toHaveLength(1)
    const first = w.queue.shift()!
    const r = computeFillRaster(first.frame, first.pxPerPageUnit)
    const img = { close: vi.fn() } as unknown as ImageBitmap
    w.onmessage!({ data: { id: first.id, ok: true, image: img, width: r.width, height: r.height, pageRect: r.pageRect, ms: 0 } })
    expect(w.queue).toHaveLength(1)
    expect(w.queue[0].frame.fills).toBe(f2.fills)
    // Stale raster shown meanwhile.
    expect(c.getFillRaster(f2, 0.5)?.image).toBe(img)
    w.flush()
    expect(img.close).toHaveBeenCalled()
    expect(w.queue).toHaveLength(0)
  })

  it('moving a frame does not recompute; stale rasters follow content origin and scale', () => {
    const w = fakeWorker()
    const c = createFillRasterCache(() => w)
    const f0 = frameWithFill()
    c.getFillRaster(f0, 0.5)
    w.flush()
    const moved = { ...f0, bounds: { ...f0.bounds, x: 300, y: 50 } }
    expect(c.getFillRaster(moved, 0.5)!.pageRect).toEqual({ x: 300, y: 50, width: 400, height: 400 })
    expect(w.queue).toHaveLength(0)
    // Corner-scale ×2 about the top-left: bounds size, scale and offset change → recompute, stale scaled.
    const scaled = { ...f0, bounds: { ...f0.bounds, width: 800, height: 800 }, content: { offsetX: 0, offsetY: 0, scale: 2 } }
    expect(c.getFillRaster(scaled, 0.5)!.pageRect).toEqual({ x: 100, y: 100, width: 800, height: 800 })
    expect(w.queue).toHaveLength(1)
  })

  it('a new but element-identical fills array is not a change', () => {
    const w = fakeWorker()
    const c = createFillRasterCache(() => w)
    const f0 = frameWithFill()
    c.getFillRaster(f0, 0.5)
    w.flush()
    c.getFillRaster({ ...f0, fills: [...f0.fills], inkStrokes: [...f0.inkStrokes] }, 0.5)
    expect(w.queue).toHaveLength(0)
  })

  it('removing all fills drops the raster', () => {
    const w = fakeWorker()
    const c = createFillRasterCache(() => w)
    const f0 = frameWithFill()
    c.getFillRaster(f0, 0.5)
    w.flush()
    expect(c.getFillRaster({ ...f0, fills: [] }, 0.5)).toBeUndefined()
    expect(c.getFillRaster(f0, 0.5)).toBeUndefined()
    expect(w.queue).toHaveLength(1)
  })

  it('peekFillRaster serves the latest raster without scheduling or invalidating', () => {
    const w = fakeWorker()
    const c = createFillRasterCache(() => w)
    const f0 = frameWithFill()
    expect(c.peekFillRaster(f0)).toBeUndefined()
    expect(w.queue).toHaveLength(0)
    c.getFillRaster(f0, 0.5)
    w.flush()
    const changed = { ...f0, fills: [...f0.fills, fillAt({ x: 10, y: 10 }, '#00ff00')], bounds: { ...f0.bounds, x: 300 } }
    const peeked = c.peekFillRaster(changed)
    expect(peeked).toBeDefined()
    expect(peeked!.pageRect.x).toBe(300) // placed for the current frame position
    expect(w.queue).toHaveLength(0) // stale, but no recompute requested
    expect(c.getFillRaster(f0, 0.5)).toBeDefined() // screen cache entry still fresh for f0
    expect(w.queue).toHaveLength(0)
  })
})
