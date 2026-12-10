/**
 * Draw Mode sketch controls for the active frame (#16/#17), mounted in the DrawDock:
 * - no sketch: "Add Sketch" (import dialog);
 * - with a sketch: a "Sketch" button opening a small panel: Replace, Move/Lock, Hide/Show, Remove,
 *   opacity slider;
 * - while the sketch is unlocked (placement mode): a floating placement bar with a hint, rotate ±15°,
 *   bigger/smaller, Fit and a big "Lock" button. Placement gestures live in src/input/sketchPlacement.ts.
 */
import { useCallback, useState } from 'react'
import { createPortal } from 'react-dom'
import { DEFAULT_SKETCH_OPACITY } from '../../../core/constants'
import { useEditorStore } from '../../store/editorStore'
import { useProjectStore } from '../../store/projectStore'
import { Popover } from '../Popover'
import { SketchImportFlow } from './AddSketchButton'
import { IconBigger, IconEye, IconEyeOff, IconFit, IconLock, IconMove, IconRotateLeft, IconRotateRight, IconSketch, IconSmaller, IconTrash } from './icons'
import {
  endSketchOpacity,
  findFrame,
  fitSketch,
  nudgeSketch,
  removeSketch,
  setSketchLocked,
  setSketchVisible,
  SKETCH_ROTATE_STEP_DEG,
  SKETCH_SCALE_STEP,
  startPlacingSketch,
  updateSketchOpacity,
} from './sketchActions'
import './sketch.css'

interface SketchState {
  has: boolean
  visible: boolean
  locked: boolean
  opacity: number
}

const NONE: SketchState = { has: false, visible: true, locked: false, opacity: DEFAULT_SKETCH_OPACITY }

/** Primitive-field selector (re-renders only when a field changes, not on every placement move). */
function useActiveSketch(pageId: string | null, frameId: string | null): SketchState {
  const has = useProjectStore((s) => !!(pageId && frameId && findFrame(s.project, pageId, frameId)?.sketch.assetId))
  const visible = useProjectStore((s) => (pageId && frameId ? (findFrame(s.project, pageId, frameId)?.sketch.visible ?? true) : true))
  const locked = useProjectStore((s) => (pageId && frameId ? (findFrame(s.project, pageId, frameId)?.sketch.locked ?? false) : false))
  const opacity = useProjectStore((s) => (pageId && frameId ? (findFrame(s.project, pageId, frameId)?.sketch.opacity ?? DEFAULT_SKETCH_OPACITY) : DEFAULT_SKETCH_OPACITY))
  return has ? { has, visible, locked, opacity } : NONE
}

export function SketchControls() {
  const pageId = useEditorStore((s) => s.currentPageId)
  const frameId = useEditorStore((s) => (s.mode === 'draw' ? s.activeFrameId : null))
  const sketch = useActiveSketch(pageId, frameId)
  const [panel, setPanel] = useState(false)
  const [importing, setImporting] = useState(false)
  const closePanel = useCallback(() => setPanel(false), [])
  if (!pageId || !frameId) return null

  const placing = sketch.has && sketch.visible && !sketch.locked
  const openImport = () => {
    setPanel(false)
    setImporting(true)
  }

  return (
    <div className="sketch-controls">
      {sketch.has ? (
        <button
          type="button"
          className={`sketch-controls__toggle${placing ? ' is-placing' : ''}`}
          aria-expanded={panel}
          data-popover-anchor
          onClick={() => setPanel((o) => !o)}
          data-testid="sketch-menu"
        >
          {sketch.visible ? <IconSketch /> : <IconEyeOff />}
          <span>Sketch</span>
        </button>
      ) : (
        <button type="button" onClick={openImport} data-testid="add-sketch">
          <IconSketch />
          <span>Add Sketch</span>
        </button>
      )}

      <Popover open={panel && sketch.has} onClose={closePanel} label="Sketch" className="sketch-panel">
        <p className="popover__title">Sketch</p>
        <div className="sketch-panel__grid">
          {sketch.locked ? (
            <button type="button" onClick={() => {
                startPlacingSketch(pageId, frameId)
                setPanel(false)
              }} data-testid="sketch-unlock">
              <IconMove />
              <span>Move it</span>
            </button>
          ) : (
            <button type="button" className="primary" onClick={() => setSketchLocked(pageId, frameId, true)} data-testid="sketch-lock-panel">
              <IconLock />
              <span>Lock</span>
            </button>
          )}
          <button type="button" onClick={() => setSketchVisible(pageId, frameId, !sketch.visible)} aria-pressed={!sketch.visible} data-testid="sketch-visibility">
            {sketch.visible ? <IconEyeOff /> : <IconEye />}
            <span>{sketch.visible ? 'Hide' : 'Show'}</span>
          </button>
          <button type="button" onClick={openImport} data-testid="sketch-replace">
            <IconSketch />
            <span>Replace</span>
          </button>
          <button
            type="button"
            className="sketch-panel__remove"
            onClick={() => {
              removeSketch(pageId, frameId)
              setPanel(false)
            }}
            data-testid="sketch-remove"
          >
            <IconTrash />
            <span>Remove</span>
          </button>
        </div>
        <label className="sketch-panel__opacity">
          <span>How strong</span>
          <input
            type="range"
            min={10}
            max={80}
            step={5}
            value={Math.round(sketch.opacity * 100)}
            onChange={(e) => updateSketchOpacity(pageId, frameId, Number(e.target.value) / 100)}
            onPointerUp={() => endSketchOpacity(pageId)}
            onKeyUp={() => endSketchOpacity(pageId)}
            onBlur={() => endSketchOpacity(pageId)}
            data-testid="sketch-opacity"
          />
        </label>
      </Popover>

      {placing && <PlacementBar pageId={pageId} frameId={frameId} />}
      {importing && <SketchImportFlow pageId={pageId} frameId={frameId} onClose={() => setImporting(false)} />}
    </div>
  )
}

/** Floating bar while placing. Portaled to the stage (the dock is transformed, so no fixed positioning inside it). */
function PlacementBar({ pageId, frameId }: { pageId: string; frameId: string }) {
  const host = document.querySelector('.stage') ?? document.body
  return createPortal(
    <div className="sketch-placebar" role="toolbar" aria-label="Place your sketch" data-testid="sketch-placebar">
      <p className="sketch-placebar__hint">
        <strong>Move your sketch</strong>
        <span>Drag it · pinch to resize · twist to turn</span>
      </p>
      <div className="sketch-placebar__buttons">
        <button type="button" aria-label="Turn left" title="Turn left" onClick={() => nudgeSketch(pageId, frameId, 1, -SKETCH_ROTATE_STEP_DEG)}>
          <IconRotateLeft />
        </button>
        <button type="button" aria-label="Turn right" title="Turn right" onClick={() => nudgeSketch(pageId, frameId, 1, SKETCH_ROTATE_STEP_DEG)}>
          <IconRotateRight />
        </button>
        <button type="button" aria-label="Smaller" title="Smaller" onClick={() => nudgeSketch(pageId, frameId, 1 / SKETCH_SCALE_STEP, 0)}>
          <IconSmaller />
        </button>
        <button type="button" aria-label="Bigger" title="Bigger" onClick={() => nudgeSketch(pageId, frameId, SKETCH_SCALE_STEP, 0)}>
          <IconBigger />
        </button>
        <button type="button" onClick={() => fitSketch(pageId, frameId)} title="Fit the sketch to the frame again">
          <IconFit />
          <span className="label-wide">Fit</span>
        </button>
        <button type="button" className="primary sketch-placebar__lock" onClick={() => setSketchLocked(pageId, frameId, true)} data-testid="sketch-lock">
          <IconLock />
          <span>Lock</span>
        </button>
      </div>
    </div>,
    host,
  )
}
