import { useId, useState } from 'react'
import {
  DEFAULT_BLEED_IN,
  DEFAULT_DPI,
  DEFAULT_SAFE_MARGIN_IN,
  inToPx,
  PAGE_PRESETS,
  type PagePresetId,
} from '../../core/constants'
import type { NewProjectOptions } from '../../core/factories'
import { Dialog } from './Dialog'
import './NewProjectDialog.css'

type SizeChoice = PagePresetId | 'custom'

const SIZE_NAMES: Record<PagePresetId, { name: string; detail: string }> = {
  'a4-portrait': { name: 'A4', detail: '8.3" × 11.7"' },
  'us-comic': { name: 'US Comic', detail: '6.625" × 10.25"' },
  'square-zine': { name: 'Square Zine', detail: '8" × 8"' },
}

const MIN_IN = 1
const MAX_IN = 30

/** Pure: dialog fields → createProject options (px at the chosen DPI). Exported for tests. */
export function newProjectOptions(f: {
  title: string
  size: SizeChoice
  customWidthIn: number
  customHeightIn: number
  dpi: number
  bleedIn: number
}): NewProjectOptions {
  const scale = f.dpi / DEFAULT_DPI
  const preset = PAGE_PRESETS.find((p) => p.id === f.size)
  const widthPx = preset ? Math.round(preset.widthPx * scale) : inToPx(f.customWidthIn, f.dpi)
  const heightPx = preset ? Math.round(preset.heightPx * scale) : inToPx(f.customHeightIn, f.dpi)
  return {
    title: f.title,
    widthPx,
    heightPx,
    dpi: f.dpi,
    bleedPx: inToPx(f.bleedIn, f.dpi),
    safeMarginPx: inToPx(DEFAULT_SAFE_MARGIN_IN, f.dpi),
  }
}

/** Little page silhouette with the size's real proportions. */
function PageShape({ w, h }: { w: number; h: number }) {
  const max = 44
  const k = max / Math.max(w, h)
  return (
    <span className="page-shape-box" aria-hidden>
      <span className="page-shape" style={{ width: w * k, height: h * k }} />
    </span>
  )
}

export function NewProjectDialog({ onCancel, onCreate }: { onCancel: () => void; onCreate: (opts: NewProjectOptions) => void }) {
  const id = useId()
  const [title, setTitle] = useState('')
  const [size, setSize] = useState<SizeChoice>('a4-portrait')
  const [customW, setCustomW] = useState('8.5')
  const [customH, setCustomH] = useState('11')
  const [dpi, setDpi] = useState(String(DEFAULT_DPI))
  const [bleed, setBleed] = useState(String(DEFAULT_BLEED_IN))

  const w = Number(customW)
  const h = Number(customH)
  const dpiN = Number(dpi)
  const bleedN = Number(bleed)
  const customOk = size !== 'custom' || (w >= MIN_IN && w <= MAX_IN && h >= MIN_IN && h <= MAX_IN)
  const dpiOk = Number.isInteger(dpiN) && dpiN >= 72 && dpiN <= 1200
  const bleedOk = Number.isFinite(bleedN) && bleedN >= 0 && bleedN <= 1
  const valid = customOk && dpiOk && bleedOk

  return (
    <Dialog onClose={onCancel} labelledBy={`${id}-title`} className="home-dialog new-project">
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault()
          if (!valid) return
          onCreate(newProjectOptions({ title, size, customWidthIn: w, customHeightIn: h, dpi: dpiN, bleedIn: bleedN }))
        }}
      >
        <h2 id={`${id}-title`}>New comic</h2>

        <label className="field">
          <span>Name</span>
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="My Comic"
            maxLength={80}
          />
        </label>

        <fieldset className="sizes">
          <legend>Page size</legend>
          {PAGE_PRESETS.map((p) => (
            <label key={p.id} className="size-option">
              <input type="radio" name="size" value={p.id} checked={size === p.id} onChange={() => setSize(p.id)} />
              <PageShape w={p.widthPx} h={p.heightPx} />
              <span className="size-name">{SIZE_NAMES[p.id].name}</span>
              <span className="size-detail">{SIZE_NAMES[p.id].detail}</span>
            </label>
          ))}
          <label className="size-option">
            <input type="radio" name="size" value="custom" checked={size === 'custom'} onChange={() => setSize('custom')} />
            <PageShape w={w > 0 ? w : 1} h={h > 0 ? h : 1} />
            <span className="size-name">Custom</span>
            <span className="size-detail">Your size</span>
          </label>
        </fieldset>

        {size === 'custom' && (
          <div className="custom-size">
            <label className="field">
              <span>Width (inches)</span>
              <input type="number" inputMode="decimal" min={MIN_IN} max={MAX_IN} step="any" value={customW} onChange={(e) => setCustomW(e.target.value)} />
            </label>
            <span className="times" aria-hidden>
              ×
            </span>
            <label className="field">
              <span>Height (inches)</span>
              <input type="number" inputMode="decimal" min={MIN_IN} max={MAX_IN} step="any" value={customH} onChange={(e) => setCustomH(e.target.value)} />
            </label>
          </div>
        )}
        {!customOk && <p className="field-error">Pick a size between {MIN_IN} and {MAX_IN} inches.</p>}

        <div className="print-settings">
          <label className="field small">
            <span>Print DPI</span>
            <input type="number" inputMode="numeric" min={72} max={1200} step={1} value={dpi} onChange={(e) => setDpi(e.target.value)} />
          </label>
          <label className="field small">
            <span>Bleed (inches)</span>
            <input type="number" inputMode="decimal" min={0} max={1} step="any" value={bleed} onChange={(e) => setBleed(e.target.value)} />
          </label>
          <p className="print-hint">Leave these as they are unless your print shop asks for something else.</p>
        </div>
        {!dpiOk && <p className="field-error">DPI must be a whole number from 72 to 1200.</p>}
        {!bleedOk && <p className="field-error">Bleed must be between 0 and 1 inch.</p>}

        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!valid}>
            Create comic
          </button>
        </div>
      </form>
    </Dialog>
  )
}
