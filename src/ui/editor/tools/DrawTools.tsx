/**
 * Draw Mode tool picker + contextual options (#13, #14, #20): Ink / Eraser / Bucket (with the
 * fill-eraser sub-mode), ink size + ink palette, fill palette (curated + recent + custom "More").
 * Tools themselves live in src/input/drawTools; this is only UI over editor.tool / toolOptions.
 *
 * To add a tool button, append to DRAW_TOOL_BUTTONS (or render your own button in DrawDock's
 * `draw-extras` slot and call setTool()).
 */
import { useState, type ReactNode } from 'react'
import { FILL_PALETTE, INK_PALETTE } from '../../../core/constants'
import type { InkSizePreset } from '../../../core/schema'
import { setTool } from '../../store/actions'
import { useEditorStore, type ToolId } from '../../store/editorStore'
import { setFillColor, setInkColor, setInkSize } from '../../store/toolOptions'
import { Popover } from '../Popover'
import { IconBucket, IconEraser, IconFillErase, IconInk } from './toolIcons'
import './tools.css'

export interface DrawToolButton {
  /** Tool selected on press. */
  tool: ToolId
  /** Tool ids for which this button shows as active (sub-modes). */
  activeFor: readonly ToolId[]
  label: string
  icon: ReactNode
}

export const DRAW_TOOL_BUTTONS: DrawToolButton[] = [
  { tool: 'ink', activeFor: ['ink'], label: 'Ink', icon: <IconInk /> },
  { tool: 'eraser', activeFor: ['eraser'], label: 'Eraser', icon: <IconEraser /> },
  { tool: 'bucket', activeFor: ['bucket', 'fill-eraser'], label: 'Fill', icon: <IconBucket /> },
]

export function ToolButtons() {
  const tool = useEditorStore((s) => s.tool)
  return (
    <div className="tools__group" role="radiogroup" aria-label="Tool">
      {DRAW_TOOL_BUTTONS.map((b) => {
        const on = b.activeFor.includes(tool)
        return (
          <button
            key={b.tool}
            role="radio"
            aria-checked={on}
            className={`tools__tool${on ? ' active' : ''}`}
            onClick={() => setTool(on && b.tool === 'bucket' ? tool : b.tool)}
            data-testid={`tool-${b.tool}`}
          >
            {b.icon}
            <span>{b.label}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Options for the active tool (empty for tools without options). */
export function ToolOptions() {
  const tool = useEditorStore((s) => s.tool)
  if (tool === 'ink') return <InkOptions />
  if (tool === 'bucket' || tool === 'fill-eraser') return <FillOptions />
  return null
}

// --- ink -------------------------------------------------------------------------------------------

const INK_SIZES: { id: InkSizePreset; label: string; dot: number }[] = [
  { id: 'fine', label: 'Fine', dot: 6 },
  { id: 'medium', label: 'Medium', dot: 11 },
  { id: 'thick', label: 'Thick', dot: 18 },
]

const COLOR_NAMES: Record<string, string> = {
  '#000000': 'black',
  '#5b5b5b': 'gray',
  '#d7263d': 'red',
  '#f46036': 'orange',
  '#f9c80e': 'yellow',
  '#1b998b': 'teal',
  '#2e86de': 'blue',
  '#6a4c93': 'purple',
  '#ffffff': 'white',
}

function InkOptions() {
  const size = useEditorStore((s) => s.toolOptions.inkSize)
  const color = useEditorStore((s) => s.toolOptions.inkColor)
  const [open, setOpen] = useState(false)
  return (
    <div className="tools__group tools__options">
      <div className="tools__sizes" role="radiogroup" aria-label="Ink size">
        {INK_SIZES.map((s) => (
          <button
            key={s.id}
            role="radio"
            aria-checked={size === s.id}
            aria-label={s.label}
            title={s.label}
            className={`tools__size${size === s.id ? ' active' : ''}`}
            onClick={() => setInkSize(s.id)}
            data-testid={`ink-size-${s.id}`}
          >
            <span className="tools__dot" style={{ width: s.dot, height: s.dot, background: color }} />
          </button>
        ))}
      </div>
      <div className="tools__anchor">
        <button
          className="swatch tools__current"
          style={{ background: color }}
          aria-label="Ink color"
          aria-expanded={open}
          data-popover-anchor
          onClick={() => setOpen((o) => !o)}
          data-testid="ink-color-button"
        />
        <Popover open={open} onClose={() => setOpen(false)} label="Ink colors" className="tools__popover">
          <h3 className="popover__title">Ink color</h3>
          <div className="tools__swatches tools__swatches--ink">
            {INK_PALETTE.map((c) => (
              <button
                key={c}
                className="swatch"
                style={{ background: c }}
                aria-label={`Ink ${COLOR_NAMES[c] ?? c}`}
                aria-pressed={c === color}
                data-color={c}
                onClick={() => {
                  setInkColor(c)
                  setOpen(false)
                }}
              />
            ))}
          </div>
        </Popover>
      </div>
    </div>
  )
}

// --- fill ------------------------------------------------------------------------------------------

function FillOptions() {
  const tool = useEditorStore((s) => s.tool)
  const color = useEditorStore((s) => s.toolOptions.fillColor)
  const recent = useEditorStore((s) => s.toolOptions.recentFillColors)
  const [open, setOpen] = useState(false)
  const erasing = tool === 'fill-eraser'
  const pick = (c: string) => {
    setFillColor(c)
    if (erasing) setTool('bucket')
  }
  return (
    <div className="tools__group tools__options">
      <div className="tools__segmented" role="radiogroup" aria-label="Fill mode">
        <button role="radio" aria-label="Paint fill" aria-checked={!erasing} className={!erasing ? 'active' : ''} onClick={() => setTool('bucket')} data-testid="fill-mode-fill">
          <IconBucket />
          <span className="label-wide">Paint</span>
        </button>
        <button role="radio" aria-label="Remove fill" aria-checked={erasing} className={erasing ? 'active' : ''} onClick={() => setTool('fill-eraser')} data-testid="fill-mode-erase">
          <IconFillErase />
          <span className="label-wide">Unfill</span>
        </button>
      </div>
      <div className="tools__recent" aria-label="Recent fill colors">
        {recent.slice(0, 4).map((c) => (
          <button key={c} className="swatch tools__mini" style={{ background: c }} aria-label={`Recent ${c}`} aria-pressed={!erasing && c === color.toLowerCase()} onClick={() => pick(c)} />
        ))}
      </div>
      <div className="tools__anchor">
        <button
          className={`swatch tools__current${erasing ? ' is-off' : ''}`}
          style={{ background: color }}
          aria-label="Fill color"
          aria-expanded={open}
          data-popover-anchor
          onClick={() => setOpen((o) => !o)}
          data-testid="fill-color-button"
        />
        <Popover open={open} onClose={() => setOpen(false)} label="Fill colors" className="tools__popover">
          <FillPalette
            color={color}
            recent={recent}
            onPick={(c, close) => {
              pick(c)
              if (close) setOpen(false)
            }}
          />
        </Popover>
      </div>
    </div>
  )
}

/** Curated palette + recent row + custom picker ("More"). */
export function FillPalette({ color, recent, onPick }: { color: string; recent: readonly string[]; onPick: (c: string, close: boolean) => void }) {
  const [more, setMore] = useState(false)
  const cur = color.toLowerCase()
  return (
    <div className="fillpalette" data-testid="fill-palette">
      <h3 className="popover__title">Fill color</h3>
      <div className="tools__swatches">
        {FILL_PALETTE.map((c) => (
          <button key={c} className="swatch" style={{ background: c }} aria-label={`Fill ${c}`} aria-pressed={c === cur} data-color={c} onClick={() => onPick(c, true)} />
        ))}
      </div>
      {recent.length > 0 && (
        <>
          <p className="fillpalette__label">Recent</p>
          <div className="tools__swatches">
            {recent.map((c) => (
              <button key={c} className="swatch" style={{ background: c }} aria-label={`Recent ${c}`} aria-pressed={c === cur} onClick={() => onPick(c, true)} />
            ))}
          </div>
        </>
      )}
      {more ? (
        <label className="fillpalette__custom">
          <span>Any color</span>
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(color) ? color : '#ffffff'} onChange={(e) => onPick(e.target.value, false)} data-testid="fill-custom" />
        </label>
      ) : (
        <button className="fillpalette__more" onClick={() => setMore(true)} data-testid="fill-more">
          More colors…
        </button>
      )}
    </div>
  )
}
