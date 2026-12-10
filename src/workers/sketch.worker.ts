/// <reference lib="webworker" />
/**
 * Sketch import worker (SPEC §5.6): decode scans (EXIF-oriented), make a preview, and produce the
 * cleaned, cropped, downscaled grayscale JPEG. Main-thread client: render/sketchClient.ts.
 */
import { cleanUpSketchRgba } from '../core/image/cleanup'
import { sketchOutputSize, toPixelRect } from '../core/image/region'
import type { Rect } from '../core/schema'

export type SketchWorkerRequest =
  | { id: number; type: 'decode'; file: Blob; maxPreviewSide: number }
  | {
      id: number
      type: 'clean'
      file: Blob
      /** Oriented scan size as reported by 'decode'; `crop` is in these px */
      imageWidth: number
      imageHeight: number
      crop: Rect
      frameWidthPx: number
      frameHeightPx: number
    }

export type SketchWorkerResponse =
  | { id: number; ok: true; type: 'decode'; width: number; height: number; preview: ImageBitmap }
  | { id: number; ok: true; type: 'clean'; blob: Blob; widthPx: number; heightPx: number }
  | { id: number; ok: false; error: string }

const JPEG_QUALITY = 0.85
/** Decode at reduced size when the output needs less than this fraction of the scan's resolution. */
const REDUCED_DECODE_BELOW = 0.75

const ORIENTED: ImageBitmapOptions = { imageOrientation: 'from-image' }

async function decode(file: Blob, maxPreviewSide: number) {
  const full = await createImageBitmap(file, ORIENTED)
  try {
    const { width, height } = full
    const s = Math.min(1, maxPreviewSide / Math.max(width, height))
    const preview = await createImageBitmap(full, {
      resizeWidth: Math.max(1, Math.round(width * s)),
      resizeHeight: Math.max(1, Math.round(height * s)),
      resizeQuality: 'high',
    })
    return { width, height, preview }
  } finally {
    full.close()
  }
}

/**
 * Decode `file` oriented, at `scale` of its full size when that saves memory. Note: Chromium applies
 * `resizeWidth/Height` in oriented space, but a crop rect passed with a Blob source is NOT oriented,
 * so we only ever resize here and crop from the resulting bitmap.
 */
async function decodeScaled(file: Blob, scale: number, full: { width: number; height: number }): Promise<{ bmp: ImageBitmap; scale: number }> {
  if (scale < REDUCED_DECODE_BELOW) {
    const w = Math.max(1, Math.round(full.width * scale))
    const h = Math.max(1, Math.round(full.height * scale))
    const bmp = await createImageBitmap(file, { ...ORIENTED, resizeWidth: w, resizeHeight: h, resizeQuality: 'high' })
    if (bmp.width === w && bmp.height === h) return { bmp, scale: w / full.width }
    bmp.close() // unexpected orientation handling: fall back to a full decode
  }
  return { bmp: await createImageBitmap(file, ORIENTED), scale: 1 }
}

async function clean(file: Blob, full: { width: number; height: number }, crop: Rect, frame: { width: number; height: number }) {
  const px = toPixelRect(crop, full)
  const out = sketchOutputSize(px, frame)
  // Decode a little above the output scale so the final resample still filters.
  const { bmp, scale } = await decodeScaled(file, Math.min(1, out.scale * 1.25), full)
  try {
    const canvas = new OffscreenCanvas(out.width, out.height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('2D canvas unavailable')
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bmp, px.x * scale, px.y * scale, px.width * scale, px.height * scale, 0, 0, out.width, out.height)
    bmp.close()
    const img = ctx.getImageData(0, 0, out.width, out.height)
    cleanUpSketchRgba(img.data, out.width, out.height)
    ctx.putImageData(img, 0, 0)
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY })
    return { blob, widthPx: out.width, heightPx: out.height }
  } finally {
    bmp.close()
  }
}

self.onmessage = async (e: MessageEvent<SketchWorkerRequest>) => {
  const req = e.data
  try {
    if (req.type === 'decode') {
      const r = await decode(req.file, req.maxPreviewSide)
      const msg: SketchWorkerResponse = { id: req.id, ok: true, type: 'decode', ...r }
      self.postMessage(msg, { transfer: [r.preview] })
    } else {
      const r = await clean(req.file, { width: req.imageWidth, height: req.imageHeight }, req.crop, { width: req.frameWidthPx, height: req.frameHeightPx })
      const msg: SketchWorkerResponse = { id: req.id, ok: true, type: 'clean', ...r }
      self.postMessage(msg)
    }
  } catch (err) {
    const msg: SketchWorkerResponse = { id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) }
    self.postMessage(msg)
  }
}
