/**
 * Tinted sketch cache: the cleaned grayscale sketch turned into SKETCH_TINT pencil on transparent paper.
 * Built once per decoded image (WeakMap keyed by the image object), at most MAX_TINT_SIDE on the long
 * side (screen-only: keeps memory bounded for big sketches; drawSketch scales it back to image units).
 */
import { SKETCH_TINT } from '../core/constants'
import { parseHexColor, tintSketchRgba } from '../core/image/tint'

export type SketchImage = CanvasImageSource & { width: number; height: number }

const MAX_TINT_SIDE = 4096
const TINT_RGB = parseHexColor(SKETCH_TINT)

const cache = new WeakMap<object, OffscreenCanvas | HTMLCanvasElement>()

function makeCanvas(w: number, h: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h)
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

export function getTintedSketch(image: SketchImage): OffscreenCanvas | HTMLCanvasElement {
  const hit = cache.get(image)
  if (hit) return hit
  const s = Math.min(1, MAX_TINT_SIDE / Math.max(image.width, image.height))
  const w = Math.max(1, Math.round(image.width * s))
  const h = Math.max(1, Math.round(image.height * s))
  const canvas = makeCanvas(w, h)
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as
    | OffscreenCanvasRenderingContext2D
    | CanvasRenderingContext2D
    | null
  if (!ctx) throw new Error('2D canvas unavailable')
  ctx.drawImage(image, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h)
  tintSketchRgba(data.data, TINT_RGB)
  ctx.putImageData(data, 0, 0)
  cache.set(image, canvas)
  return canvas
}
