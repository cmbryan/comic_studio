/**
 * Main-thread client for workers/sketch.worker.ts. One short-lived worker per call, so the memory
 * used for decoding big scans is released as soon as the result is back.
 */
import type { Rect } from '../core/schema'
import type { SketchWorkerRequest, SketchWorkerResponse } from '../workers/sketch.worker'

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
type Ok<T extends SketchWorkerRequest['type']> = Extract<SketchWorkerResponse, { ok: true; type: T }>

let nextId = 1

function run<T extends SketchWorkerRequest['type']>(req: DistributiveOmit<Extract<SketchWorkerRequest, { type: T }>, 'id'>): Promise<Ok<T>> {
  const worker = new Worker(new URL('../workers/sketch.worker.ts', import.meta.url), { type: 'module', name: 'sketch' })
  const id = nextId++
  return new Promise<Ok<T>>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<SketchWorkerResponse>) => {
      if (e.data.id !== id) return
      worker.terminate()
      if (e.data.ok) resolve(e.data as Ok<T>)
      else reject(new Error(e.data.error))
    }
    worker.onerror = (e) => {
      worker.terminate()
      reject(new Error(e.message || 'Sketch worker failed'))
    }
    worker.postMessage({ ...req, id })
  })
}

export interface DecodedScan {
  /** Oriented (EXIF-applied) full-resolution size: region rects are in these px */
  width: number
  height: number
  /** Downscaled preview (long side ≤ maxPreviewSide). Caller should close() it when done. */
  preview: ImageBitmap
}

/** Decode a scan/photo file. Rejects if the file is not a decodable image. */
export async function decodeScan(file: Blob, maxPreviewSide = 2048): Promise<DecodedScan> {
  const r = await run<'decode'>({ type: 'decode', file, maxPreviewSide })
  return { width: r.width, height: r.height, preview: r.preview }
}

export interface CleanSketchResult {
  /** Grayscale JPEG (q 0.85) */
  blob: Blob
  widthPx: number
  heightPx: number
}

/**
 * Crop `crop` (oriented scan px) out of `file`, downscale to ≤ 2× the frame size (cover sense, never
 * upscale), grayscale + auto-levels, encode JPEG.
 */
export async function cleanSketch(
  file: Blob,
  scan: { width: number; height: number },
  crop: Rect,
  frame: { widthPx: number; heightPx: number },
): Promise<CleanSketchResult> {
  const r = await run<'clean'>({
    type: 'clean',
    file,
    imageWidth: scan.width,
    imageHeight: scan.height,
    crop,
    frameWidthPx: frame.widthPx,
    frameHeightPx: frame.heightPx,
  })
  return { blob: r.blob, widthPx: r.widthPx, heightPx: r.heightPx }
}
