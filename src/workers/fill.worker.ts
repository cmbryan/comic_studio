/**
 * Fill worker (SPEC §5.8): computes a frame's flat-color raster off the main thread.
 * Client: render/fillCache.ts. Jobs are processed in arrival order.
 */
import { computeFillRaster, type FillFrameInput } from '../core/fill'
import type { Rect } from '../core/schema'

export interface FillWorkerRequest {
  id: number
  frame: FillFrameInput
  pxPerPageUnit: number
}

export type FillWorkerResponse =
  | { id: number; ok: true; image: ImageBitmap; width: number; height: number; pageRect: Rect; ms: number }
  | { id: number; ok: false; error: string }

self.onmessage = async (ev: MessageEvent<FillWorkerRequest>) => {
  const { id, frame, pxPerPageUnit } = ev.data
  try {
    const t0 = performance.now()
    const r = computeFillRaster(frame, pxPerPageUnit)
    const image = await createImageBitmap(new ImageData(r.data, r.width, r.height))
    const res: FillWorkerResponse = { id, ok: true, image, width: r.width, height: r.height, pageRect: r.pageRect, ms: performance.now() - t0 }
    self.postMessage(res, { transfer: [image] })
  } catch (e) {
    const res: FillWorkerResponse = { id, ok: false, error: e instanceof Error ? e.message : String(e) }
    self.postMessage(res)
  }
}
