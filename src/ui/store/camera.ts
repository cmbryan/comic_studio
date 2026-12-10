/**
 * Camera control: direct sets (gestures) and eased animations (Zoom to Frame, 300ms).
 * Animations write `editor.camera` once per animation frame; the renderer redraws via rAF.
 */
import { bleedRect, easeInOutCubic, fitRectCamera, interpolateCamera, viewportInnerRect, type Camera, type Insets, type Viewport } from '../../core/geometry'
import type { ComicPage, Rect } from '../../core/schema'
import { useEditorStore, type EditorMode } from './editorStore'
import { useProjectStore } from './projectStore'

export const ZOOM_ANIMATION_MS = 300
/** Full page view: bleed box fills this fraction of the inset viewport. */
export const PAGE_FIT_FILL = 0.94

/**
 * Screen area covered by floating chrome over the canvas, per mode (CSS px). The editor CSS uses
 * the same numbers (set as custom properties on the editor root), so fits never depend on
 * measuring DOM mid-animation.
 */
export const CHROME_INSETS: Record<EditorMode, Insets> = {
  layout: { top: 76, right: 12, bottom: 156, left: 92 },
  draw: { top: 16, right: 16, bottom: 96, left: 16 },
}

/** Current canvas size with the chrome insets of `mode`. */
export function viewportFor(mode: EditorMode): Viewport {
  const { width, height } = useEditorStore.getState().viewport
  return { width, height, insets: CHROME_INSETS[mode] }
}

let animFrame: number | null = null
let animResolve: (() => void) | null = null

export function cancelCameraAnimation(): void {
  if (animFrame !== null) cancelAnimationFrame(animFrame)
  animFrame = null
  if (animResolve) animResolve()
  animResolve = null
  if (useEditorStore.getState().cameraAnimating) useEditorStore.setState({ cameraAnimating: false })
}

/** Set the camera immediately (cancels any running animation). */
export function setCamera(camera: Camera): void {
  if (animFrame !== null) cancelCameraAnimation()
  useEditorStore.setState({ camera })
}

/** Eased animation to `target`; resolves when done or cancelled. */
export function animateCamera(target: Camera, durationMs = ZOOM_ANIMATION_MS): Promise<void> {
  cancelCameraAnimation()
  const start = useEditorStore.getState().camera
  const vp = useEditorStore.getState().viewport
  const pivot = { x: vp.width / 2, y: vp.height / 2 }
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  if (durationMs <= 0 || reduced || typeof requestAnimationFrame !== 'function') {
    useEditorStore.setState({ camera: target })
    return Promise.resolve()
  }
  useEditorStore.setState({ cameraAnimating: true })
  return new Promise((resolve) => {
    animResolve = resolve
    const t0 = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / durationMs)
      useEditorStore.setState({ camera: interpolateCamera(start, target, easeInOutCubic(t), pivot) })
      if (t < 1) {
        animFrame = requestAnimationFrame(step)
      } else {
        animFrame = null
        animResolve = null
        useEditorStore.setState({ cameraAnimating: false })
        resolve()
      }
    }
    animFrame = requestAnimationFrame(step)
  })
}

export function pageFitCamera(page: ComicPage, viewport = viewportFor('layout')): Camera | null {
  const project = useProjectStore.getState().project
  if (!project) return null
  return fitRectCamera(bleedRect(project.pageConfig, page.layout), viewport, PAGE_FIT_FILL)
}

export function rectFitCamera(rect: Rect, viewport = viewportFor('draw')): Camera {
  return fitRectCamera(rect, viewport)
}

/**
 * Update the canvas size (CSS px). The page point at the center of the usable area stays put
 * (rotation / window resize).
 */
export function setViewportSize(width: number, height: number): void {
  const { viewport: prev, camera, mode } = useEditorStore.getState()
  if (prev.width === width && prev.height === height) return
  const insets = CHROME_INSETS[mode]
  const a = viewportInnerRect({ ...prev, insets })
  const b = viewportInnerRect({ width, height, insets })
  const dx = b.x + b.width / 2 - (a.x + a.width / 2)
  const dy = b.y + b.height / 2 - (a.y + a.height / 2)
  useEditorStore.setState({ viewport: { width, height }, camera: { ...camera, x: camera.x + dx, y: camera.y + dy } })
}
