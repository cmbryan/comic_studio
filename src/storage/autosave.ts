/**
 * Debounced autosave (SPEC §5.11): save ~1s after the last change, and immediately when the page is
 * hidden (`visibilitychange` → hidden) or unloaded (`pagehide`). Saves never overlap.
 */
import { AUTOSAVE_DEBOUNCE_MS } from '../core/constants'

export interface Autosaver {
  /** Mark dirty; saves after `debounceMs` of quiet. */
  schedule(): void
  /** Save now if dirty; resolves when all pending/in-flight saves are done. Rejects if this save fails. */
  flush(): Promise<void>
  /** Stop listening for page events; pending changes are flushed (fire-and-forget). */
  dispose(): void
}

export interface AutosaverOptions {
  debounceMs?: number
  /** Called when a background save (timer / page hide) fails. The change stays dirty. */
  onError?: (error: unknown) => void
}

export function createAutosaver(save: () => Promise<void>, opts: AutosaverOptions = {}): Autosaver {
  const { debounceMs = AUTOSAVE_DEBOUNCE_MS, onError = (e) => console.error('Autosave failed', e) } = opts
  let timer: ReturnType<typeof setTimeout> | undefined
  let dirty = false
  let inFlight: Promise<void> = Promise.resolve()

  const clearTimer = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }

  const run = (): Promise<void> => {
    clearTimer()
    if (!dirty) return inFlight
    dirty = false
    const p = inFlight.then(save).catch((e: unknown) => {
      dirty = true
      throw e
    })
    inFlight = p.catch(() => undefined)
    return p
  }

  const background = () => void run().catch(onError)

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') background()
  }

  const hasDom = typeof window !== 'undefined' && typeof document !== 'undefined'
  if (hasDom) {
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', background)
  }

  return {
    schedule() {
      dirty = true
      clearTimer()
      timer = setTimeout(background, debounceMs)
    },
    flush: run,
    dispose() {
      if (hasDom) {
        document.removeEventListener('visibilitychange', onVisibility)
        window.removeEventListener('pagehide', background)
      }
      background()
    },
  }
}
