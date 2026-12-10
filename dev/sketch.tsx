/**
 * Dev harness for SketchImportDialog (not part of the build). Served by `npx vite` at
 * /comic_studio/dev/sketch.html?w=2400&h=1200 (frame size in page px). Exposes the last result on
 * `window.__sketchResult` for e2e/sketch.spec.ts.
 */
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../src/ui/theme.css'
import { SketchImportDialog, type SketchImportResult } from '../src/ui/sketch/SketchImportDialog'

declare global {
  interface Window {
    __sketchResult?: { widthPx: number; heightPx: number; url: string; size: number; type: string } | 'cancelled'
  }
}

const params = new URLSearchParams(location.search)
const FRAME = { w: Number(params.get('w') ?? 2400), h: Number(params.get('h') ?? 1500) }

function Harness() {
  const [open, setOpen] = useState(params.get('open') !== '0')
  const [result, setResult] = useState<(SketchImportResult & { url: string }) | null>(null)
  return (
    <div style={{ padding: 24, display: 'grid', gap: 16, height: '100%', overflow: 'auto' }}>
      <h1>Sketch import harness</h1>
      <p>
        Frame {FRAME.w} × {FRAME.h} page px
      </p>
      <div>
        <button className="primary" onClick={() => setOpen(true)} data-testid="open-dialog">
          Add Sketch
        </button>
      </div>
      {result && (
        <div data-testid="harness-result">
          <p>
            Result: {result.widthPx} × {result.heightPx}, {(result.blob.size / 1024).toFixed(0)} KB, {result.blob.type}
          </p>
          <img src={result.url} alt="cleaned sketch" style={{ maxWidth: 600, background: 'white' }} />
        </div>
      )}
      {open && (
        <SketchImportDialog
          frameWidthPx={FRAME.w}
          frameHeightPx={FRAME.h}
          onCancel={() => {
            window.__sketchResult = 'cancelled'
            setOpen(false)
          }}
          onDone={(r) => {
            const url = URL.createObjectURL(r.blob)
            window.__sketchResult = { widthPx: r.widthPx, heightPx: r.heightPx, url, size: r.blob.size, type: r.blob.type }
            setResult({ ...r, url })
            setOpen(false)
          }}
        />
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
)
