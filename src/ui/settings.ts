/**
 * App-level settings (SPEC §5.5): stored in localStorage, never in the project, never undoable.
 */
import { useSyncExternalStore } from 'react'
import { LOCAL_STORAGE_PREFIX } from '../core/constants'

export interface AppSettings {
  /** Pen Only override: 'auto' = on once a pen has been seen on this device. */
  penOnly: 'auto' | 'on' | 'off'
  /** 2-finger tap undo / 3-finger tap redo. */
  tapGestures: boolean
  /** Frame snapping in Layout Mode. */
  snapping: boolean
}

export const DEFAULT_SETTINGS: AppSettings = { penOnly: 'auto', tapGestures: true, snapping: true }

const KEY = `${LOCAL_STORAGE_PREFIX}settings`
const listeners = new Set<() => void>()
let cached: AppSettings | null = null

function read(): AppSettings {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) }
  } catch {
    // unavailable or corrupt storage → defaults
  }
  return { ...DEFAULT_SETTINGS }
}

export function getSettings(): AppSettings {
  if (!cached) cached = read()
  return cached
}

export function updateSettings(patch: Partial<AppSettings>): void {
  cached = { ...getSettings(), ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(cached))
  } catch {
    // ignore quota / private mode
  }
  for (const l of listeners) l()
}

export function subscribeSettings(cb: () => void): () => void {
  listeners.add(cb)
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cached = read()
      cb()
    }
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(cb)
    window.removeEventListener('storage', onStorage)
  }
}

/** React hook: current settings, re-renders on change. */
export function useSettings(): AppSettings {
  return useSyncExternalStore(subscribeSettings, getSettings)
}

// --- pen detection (device state, not a setting) ------------------------------------------------

const PEN_SEEN_KEY = `${LOCAL_STORAGE_PREFIX}pen-seen`
let penSeen: boolean | null = null

/** True once a `pointerType === 'pen'` event has been seen on this device (persisted). */
export function isPenSeen(): boolean {
  if (penSeen === null) {
    try {
      penSeen = localStorage.getItem(PEN_SEEN_KEY) === '1'
    } catch {
      penSeen = false
    }
  }
  return penSeen
}

/** Record that this device has a pen; Pen Only 'auto' turns on from now on. */
export function markPenSeen(): void {
  if (isPenSeen()) return
  penSeen = true
  try {
    localStorage.setItem(PEN_SEEN_KEY, '1')
  } catch {
    // ignore
  }
  for (const l of listeners) l()
}

/** Pen Only mode in effect: the override, or (auto) whether a pen has been seen. */
export function resolvePenOnly(setting: AppSettings['penOnly'], seen: boolean): boolean {
  return setting === 'on' || (setting === 'auto' && seen)
}

export function isPenOnlyActive(): boolean {
  return resolvePenOnly(getSettings().penOnly, isPenSeen())
}

/** React hook: whether a pen has been seen (re-renders when first detected). */
export function usePenSeen(): boolean {
  return useSyncExternalStore(subscribeSettings, isPenSeen)
}
