/**
 * CONTRACT (owner: ink/fill agent). Main-thread per-frame fill raster cache (SPEC §5.8).
 * getFillRaster returns the latest raster (possibly stale while a worker recompute runs) and
 * schedules a recompute when the frame's ink/fills/content/bounds or density changed.
 * Draw `image` into `pageRect` in PAGE coords (under the frame clip, below ink).
 *
 * Staleness key: identity of `inkStrokes` / `fills` arrays (falling back to a shallow element-
 * identity compare, so a re-created array holding the same immutable stroke/fill objects is not
 * a change), plus content offset/scale and bounds width/height by value, plus quantized density.
 * This relies on the store being immutable (immer): strokes/fills are never mutated in place.
 * bounds.x/y are NOT part of the key: moving a frame only moves the raster. Stale rasters are
 * positioned relative to the current content origin and scaled with content.scale, so they
 * follow move / crop / corner-scale until the fresh raster arrives.
 *
 * One worker, at most one in-flight job per frame; requests that arrive while a job runs are
 * coalesced into a single follow-up job with the latest inputs.
 */
import { displayFillDensity } from '../core/fill'
import type { ComicFrame, FillAction, InkStroke, Rect } from '../core/schema'
import type { FillWorkerRequest, FillWorkerResponse } from '../workers/fill.worker'
import type { Ctx2D } from './types'

export interface FillRaster {
  image: CanvasImageSource
  pageRect: Rect
}

/** Total cached raster pixels before least-recently-used frames are evicted (~4 bytes each). */
export const FILL_CACHE_BUDGET_PIXELS = 24_000_000

/**
 * Snap the screen density to a fill raster density (core displayFillDensity: 0.5 or 1) so zooming
 * doesn't thrash and screen/print agree on which gaps leak.
 */
export function quantizeDensity(pxPerPageUnit: number, bounds: Pick<Rect, 'width' | 'height'>): number {
  return displayFillDensity(pxPerPageUnit, bounds)
}

interface Key {
  inkStrokes: readonly InkStroke[]
  fills: readonly FillAction[]
  offsetX: number
  offsetY: number
  scale: number
  width: number
  height: number
  d: number
}

function sameArray<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function sameKey(a: Key, b: Key): boolean {
  return (
    a.d === b.d &&
    a.width === b.width &&
    a.height === b.height &&
    a.offsetX === b.offsetX &&
    a.offsetY === b.offsetY &&
    a.scale === b.scale &&
    sameArray(a.fills, b.fills) &&
    sameArray(a.inkStrokes, b.inkStrokes)
  )
}

function keyOf(frame: ComicFrame, d: number): Key {
  const { content, bounds } = frame
  return {
    inkStrokes: frame.inkStrokes,
    fills: frame.fills,
    offsetX: content.offsetX,
    offsetY: content.offsetY,
    scale: content.scale,
    width: bounds.width,
    height: bounds.height,
    d,
  }
}

interface CachedRaster {
  image: CanvasImageSource & { close?: () => void }
  key: Key
  pixels: number
  /** Raster rect relative to the content origin, in page units at the key's content scale. */
  rel: Rect
}

interface Entry {
  raster?: CachedRaster
  inFlight?: { id: number; key: Key }
  /** Latest inputs requested while a job was in flight. */
  wanted?: { frame: ComicFrame; key: Key }
  failedKey?: Key
}

/** Minimal worker surface (lets tests inject a fake). */
export interface FillWorkerPort {
  postMessage(req: FillWorkerRequest): void
  onmessage: ((ev: { data: FillWorkerResponse }) => void) | null
  onerror: ((ev: unknown) => void) | null
}

export interface FillRasterCache {
  getFillRaster(frame: ComicFrame, pxPerPageUnit: number): FillRaster | undefined
  /**
   * Latest raster placed for `frame` (possibly stale), WITHOUT scheduling work or touching LRU order.
   * For thumbnails / cover: never thrashes the screen cache with other densities.
   */
  peekFillRaster(frame: ComicFrame): FillRaster | undefined
  onFillRasterUpdate(cb: () => void): () => void
  /** Drop a frame's raster (e.g. frame deleted). */
  evict(frameId: string): void
  clear(): void
}

export function createFillRasterCache(createWorker: () => FillWorkerPort, budgetPixels = FILL_CACHE_BUDGET_PIXELS): FillRasterCache {
  const entries = new Map<string, Entry>()
  const listeners = new Set<() => void>()
  const jobs = new Map<number, string>() // job id → frame id
  let worker: FillWorkerPort | undefined
  let nextId = 1

  function getWorker(): FillWorkerPort {
    if (!worker) {
      worker = createWorker()
      worker.onmessage = (ev) => onResult(ev.data)
      worker.onerror = (ev) => {
        console.error('fill worker error', ev)
        for (const [, frameId] of jobs) {
          const e = entries.get(frameId)
          if (e?.inFlight) {
            e.failedKey = e.inFlight.key
            e.inFlight = undefined
          }
        }
        jobs.clear()
      }
    }
    return worker
  }

  function post(entry: Entry, frameId: string, frame: ComicFrame, key: Key): void {
    const id = nextId++
    entry.inFlight = { id, key }
    jobs.set(id, frameId)
    const { bounds, content, inkStrokes, fills } = frame
    getWorker().postMessage({ id, frame: { bounds, content, inkStrokes, fills }, pxPerPageUnit: key.d })
  }

  function dispose(r: CachedRaster | undefined): void {
    r?.image.close?.()
  }

  function onResult(res: FillWorkerResponse): void {
    const frameId = jobs.get(res.id)
    jobs.delete(res.id)
    const entry = frameId === undefined ? undefined : entries.get(frameId)
    if (!entry || entry.inFlight?.id !== res.id) {
      if (res.ok) res.image.close()
      return
    }
    const key = entry.inFlight.key
    entry.inFlight = undefined
    if (res.ok) {
      dispose(entry.raster)
      entry.raster = {
        image: res.image,
        key,
        pixels: res.width * res.height,
        rel: { x: -key.offsetX, y: -key.offsetY, width: res.pageRect.width, height: res.pageRect.height },
      }
      entry.failedKey = undefined
      evictOverBudget(frameId!)
    } else {
      console.error('fill worker job failed', res.error)
      entry.failedKey = key
    }
    const wanted = entry.wanted
    entry.wanted = undefined
    if (wanted && !(entry.raster && sameKey(entry.raster.key, wanted.key)) && !(entry.failedKey && sameKey(entry.failedKey, wanted.key)))
      post(entry, frameId!, wanted.frame, wanted.key)
    if (res.ok) for (const cb of [...listeners]) cb()
  }

  function evictOverBudget(keepId: string): void {
    let total = 0
    for (const e of entries.values()) total += e.raster?.pixels ?? 0
    // Map iteration order = least recently used first.
    for (const [id, e] of entries) {
      if (total <= budgetPixels) break
      if (!e.raster || e.inFlight || id === keepId) continue
      total -= e.raster.pixels
      dispose(e.raster)
      entries.delete(id)
    }
  }

  function place(r: CachedRaster, frame: ComicFrame): FillRaster {
    const { bounds, content } = frame
    const k = content.scale / r.key.scale
    return {
      image: r.image,
      pageRect: {
        x: bounds.x + content.offsetX + r.rel.x * k,
        y: bounds.y + content.offsetY + r.rel.y * k,
        width: r.rel.width * k,
        height: r.rel.height * k,
      },
    }
  }

  function getFillRaster(frame: ComicFrame, pxPerPageUnit: number): FillRaster | undefined {
    let entry = entries.get(frame.id)
    if (frame.fills.length === 0) {
      if (entry) {
        dispose(entry.raster)
        entry.raster = undefined
        entry.wanted = undefined
        if (!entry.inFlight) entries.delete(frame.id)
      }
      return undefined
    }
    if (entry) {
      entries.delete(frame.id) // LRU touch
      entries.set(frame.id, entry)
    } else {
      entry = {}
      entries.set(frame.id, entry)
    }
    const key = keyOf(frame, quantizeDensity(pxPerPageUnit, frame.bounds))
    const fresh = entry.raster && sameKey(entry.raster.key, key)
    if (!fresh) {
      if (entry.inFlight) {
        if (!sameKey(entry.inFlight.key, key)) entry.wanted = { frame, key }
        else entry.wanted = undefined
      } else if (!(entry.failedKey && sameKey(entry.failedKey, key))) post(entry, frame.id, frame, key)
    }
    return entry.raster && place(entry.raster, frame)
  }

  return {
    getFillRaster,
    peekFillRaster(frame) {
      if (frame.fills.length === 0) return undefined
      const r = entries.get(frame.id)?.raster
      return r && place(r, frame)
    },
    onFillRasterUpdate(cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    evict(frameId) {
      const e = entries.get(frameId)
      if (!e) return
      dispose(e.raster)
      entries.delete(frameId)
    },
    clear() {
      for (const e of entries.values()) dispose(e.raster)
      entries.clear()
    },
  }
}

let defaultCache: FillRasterCache | undefined
function cache(): FillRasterCache {
  defaultCache ??= createFillRasterCache(
    () => new Worker(new URL('../workers/fill.worker.ts', import.meta.url), { type: 'module' }) as unknown as FillWorkerPort,
  )
  return defaultCache
}

export function getFillRaster(frame: ComicFrame, pxPerPageUnit: number): FillRaster | undefined {
  return cache().getFillRaster(frame, pxPerPageUnit)
}

/** Non-invalidating read of the latest raster (thumbnails). Never creates the worker. */
export function peekFillRaster(frame: ComicFrame): FillRaster | undefined {
  return defaultCache?.peekFillRaster(frame)
}

/** Subscribe to "a raster became ready" (caller should redraw). Returns unsubscribe. */
export function onFillRasterUpdate(cb: () => void): () => void {
  return cache().onFillRasterUpdate(cb)
}

export function evictFillRaster(frameId: string): void {
  cache().evict(frameId)
}

export function clearFillRasters(): void {
  cache().clear()
}

/**
 * Convenience: draw a frame's fill raster in PAGE coords (caller applied page→device transform
 * and the frame clip). `pxPerPageUnit` = device px per page unit at the current zoom.
 */
export function drawFrameFill(ctx: Ctx2D, frame: ComicFrame, pxPerPageUnit: number): void {
  const r = getFillRaster(frame, pxPerPageUnit)
  if (r) ctx.drawImage(r.image, r.pageRect.x, r.pageRect.y, r.pageRect.width, r.pageRect.height)
}
