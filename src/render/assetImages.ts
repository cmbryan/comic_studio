/**
 * Decoded asset images for rendering. `getAssetImage` is synchronous for the draw loop: it returns
 * the bitmap if decoded, otherwise kicks off a lazy load (storage `getAsset` → createImageBitmap)
 * and returns undefined; subscribers of `onAssetImageLoaded` are told when to redraw.
 */
import { getAsset } from '../storage'

export type AssetImage = ImageBitmap

type Entry = { state: 'loading' } | { state: 'ready'; image: ImageBitmap } | { state: 'error' }

const cache = new Map<string, Entry>()
const listeners = new Set<(assetId: string) => void>()

export function getAssetImage(assetId: string): AssetImage | undefined {
  const e = cache.get(assetId)
  if (e?.state === 'ready') return e.image
  if (!e) void load(assetId)
  return undefined
}

/** Resolve once the image is decoded (or undefined if missing / undecodable). */
export async function loadAssetImage(assetId: string): Promise<AssetImage | undefined> {
  const e = cache.get(assetId)
  if (e?.state === 'ready') return e.image
  if (e?.state === 'error') return undefined
  return load(assetId)
}

const inflight = new Map<string, Promise<AssetImage | undefined>>()

function load(assetId: string): Promise<AssetImage | undefined> {
  const existing = inflight.get(assetId)
  if (existing) return existing
  cache.set(assetId, { state: 'loading' })
  const p = (async () => {
    try {
      const blob = await getAsset(assetId)
      if (!blob) throw new Error('missing asset')
      const image = await createImageBitmap(blob)
      cache.set(assetId, { state: 'ready', image })
      for (const l of listeners) l(assetId)
      return image
    } catch {
      cache.set(assetId, { state: 'error' })
      return undefined
    } finally {
      inflight.delete(assetId)
    }
  })()
  inflight.set(assetId, p)
  return p
}

/** Subscribe to "an asset image finished decoding". Returns unsubscribe. */
export function onAssetImageLoaded(cb: (assetId: string) => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

/** Drop decoded images (e.g. when leaving the editor) to free memory. */
export function clearAssetImages(): void {
  for (const e of cache.values()) if (e.state === 'ready') e.image.close()
  cache.clear()
}
