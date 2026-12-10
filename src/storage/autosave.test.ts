// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAutosaver } from './autosave'

const setVisibility = (state: DocumentVisibilityState) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('createAutosaver', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    setVisibility('visible')
  })

  it('debounces: saves once, debounceMs after the last change', async () => {
    const save = vi.fn(async () => {})
    const a = createAutosaver(save, { debounceMs: 1000 })
    a.schedule()
    await vi.advanceTimersByTimeAsync(600)
    a.schedule()
    await vi.advanceTimersByTimeAsync(600)
    expect(save).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(400)
    expect(save).toHaveBeenCalledTimes(1)
    a.dispose()
  })

  it('flush saves immediately and only when dirty', async () => {
    const save = vi.fn(async () => {})
    const a = createAutosaver(save, { debounceMs: 1000 })
    await a.flush()
    expect(save).not.toHaveBeenCalled()
    a.schedule()
    await a.flush()
    expect(save).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2000)
    expect(save).toHaveBeenCalledTimes(1)
    a.dispose()
  })

  it('flushes on visibilitychange → hidden', async () => {
    const save = vi.fn(async () => {})
    const a = createAutosaver(save)
    a.schedule()
    setVisibility('hidden')
    await vi.advanceTimersByTimeAsync(0)
    expect(save).toHaveBeenCalledTimes(1)
    a.dispose()
  })

  it('flushes on pagehide', async () => {
    const save = vi.fn(async () => {})
    const a = createAutosaver(save)
    a.schedule()
    window.dispatchEvent(new Event('pagehide'))
    await vi.advanceTimersByTimeAsync(0)
    expect(save).toHaveBeenCalledTimes(1)
    a.dispose()
  })

  it('never overlaps saves', async () => {
    let running = 0
    let maxRunning = 0
    const save = vi.fn(async () => {
      running++
      maxRunning = Math.max(maxRunning, running)
      await new Promise((r) => setTimeout(r, 500))
      running--
    })
    const a = createAutosaver(save, { debounceMs: 100 })
    a.schedule()
    await vi.advanceTimersByTimeAsync(150) // first save running
    a.schedule()
    const done = a.flush()
    await vi.advanceTimersByTimeAsync(2000)
    await done
    expect(save).toHaveBeenCalledTimes(2)
    expect(maxRunning).toBe(1)
    a.dispose()
  })

  it('keeps changes dirty after a failed save and reports background errors', async () => {
    const onError = vi.fn()
    const save = vi.fn().mockRejectedValueOnce(new Error('quota')).mockResolvedValue(undefined)
    const a = createAutosaver(save, { debounceMs: 100, onError })
    a.schedule()
    await vi.advanceTimersByTimeAsync(100)
    expect(onError).toHaveBeenCalledOnce()
    await a.flush()
    expect(save).toHaveBeenCalledTimes(2)
    a.dispose()
  })

  it('dispose stops listening and flushes pending changes', async () => {
    const save = vi.fn(async () => {})
    const a = createAutosaver(save)
    a.schedule()
    a.dispose()
    await vi.advanceTimersByTimeAsync(0)
    expect(save).toHaveBeenCalledTimes(1)
    a.schedule()
    window.dispatchEvent(new Event('pagehide'))
    await vi.advanceTimersByTimeAsync(0)
    expect(save).toHaveBeenCalledTimes(1)
  })
})
