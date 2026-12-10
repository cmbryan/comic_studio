/**
 * Sketch import (SPEC §5.6 steps 1–3, 5): choose a scan → pick the area → clean up → "Use sketch".
 * Self-contained full-screen sheet; the caller stores `result.blob` as an asset and places it.
 *
 * Free (unlocked) selections are kept as drawn: the stored sketch is exactly the chosen area, and
 * placement (defaultSketchTransform) cover-fits it to the frame, centered — so it overflows the frame
 * along one axis and can be panned when placing.
 */
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { conformToAspect, largestCenteredRect } from '../../core/image/region'
import type { Rect } from '../../core/schema'
import { cleanSketch, decodeScan, type CleanSketchResult, type DecodedScan } from '../../render/sketchClient'
import { RegionSelector } from './RegionSelector'
import { SketchPreview } from './SketchPreview'
import './SketchImportDialog.css'

export interface SketchImportResult {
  blob: Blob
  widthPx: number
  heightPx: number
}

export interface SketchImportDialogProps {
  /** Frame size in page px @300 DPI */
  frameWidthPx: number
  frameHeightPx: number
  onDone(result: SketchImportResult): void
  onCancel(): void
}

type Step = 'choose' | 'region' | 'clean'

interface Cleaned extends CleanSketchResult {
  bitmap: ImageBitmap
}

const STEPS: { id: Step; label: string }[] = [
  { id: 'choose', label: 'Choose scan' },
  { id: 'region', label: 'Pick the part' },
  { id: 'clean', label: 'Clean up' },
]

export function SketchImportDialog({ frameWidthPx, frameHeightPx, onDone, onCancel }: SketchImportDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const aspect = frameWidthPx / frameHeightPx

  const [step, setStep] = useState<Step>('choose')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [scan, setScan] = useState<DecodedScan | null>(null)
  const [rect, setRect] = useState<Rect>({ x: 0, y: 0, width: 1, height: 1 })
  const [locked, setLocked] = useState(true)
  const [cleaned, setCleaned] = useState<Cleaned | null>(null)
  /** Bumped to invalidate in-flight worker jobs (back/cancel/new file). */
  const job = useRef(0)

  useEffect(() => {
    const d = dialogRef.current
    if (d && !d.open) d.showModal()
    titleRef.current?.focus() // not the close button: avoids a focus ring on open
    return () => d?.close()
  }, [])

  // Release decoded bitmaps when replaced or on unmount.
  useEffect(() => () => scan?.preview.close(), [scan])
  useEffect(() => () => cleaned?.bitmap.close(), [cleaned])
  useEffect(() => () => void job.current++, [])

  const loadFile = useCallback(
    async (f: File) => {
      const my = ++job.current
      setError(null)
      setBusy('Opening your picture…')
      try {
        const decoded = await decodeScan(f)
        if (my !== job.current) return decoded.preview.close()
        setFile(f)
        setScan(decoded)
        setCleaned(null)
        setLocked(true)
        setRect(largestCenteredRect(decoded, aspect))
        setStep('region')
      } catch {
        if (my === job.current) setError("Hmm, that file doesn't look like a picture. Try another one!")
      } finally {
        if (my === job.current) setBusy(null)
      }
    },
    [aspect],
  )

  const runCleanUp = async () => {
    if (!file || !scan) return
    const my = ++job.current
    setStep('clean')
    setCleaned(null)
    setError(null)
    setBusy('Cleaning up your sketch…')
    try {
      const r = await cleanSketch(file, scan, rect, { widthPx: frameWidthPx, heightPx: frameHeightPx })
      const bitmap = await createImageBitmap(r.blob)
      if (my !== job.current) return bitmap.close()
      setCleaned({ ...r, bitmap })
    } catch {
      if (my === job.current) {
        setError('Something went wrong while cleaning up. Try again, or pick a smaller part.')
        setStep('region')
      }
    } finally {
      if (my === job.current) setBusy(null)
    }
  }

  const toggleLock = () => {
    if (!scan) return
    if (!locked) setRect(conformToAspect(rect, aspect, scan))
    setLocked(!locked)
  }

  const selectAll = () => {
    if (!scan) return
    setRect(locked ? largestCenteredRect(scan, aspect) : { x: 0, y: 0, width: scan.width, height: scan.height })
  }

  const back = () => {
    job.current++
    setBusy(null)
    setError(null)
    setStep(step === 'clean' ? 'region' : 'choose')
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    const f = e.dataTransfer.files[0]
    if (f) void loadFile(f)
  }

  const stepIndex = STEPS.findIndex((s) => s.id === step)

  return (
    <dialog
      ref={dialogRef}
      className="sketch-import"
      aria-labelledby="sketch-import-title"
      onCancel={(e) => {
        e.preventDefault()
        onCancel()
      }}
    >
      <header className="si-header">
        <h2 id="sketch-import-title" ref={titleRef} tabIndex={-1}>Add a sketch</h2>
        <ol className="si-steps" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s.id} className={i === stepIndex ? 'current' : i < stepIndex ? 'done' : ''} aria-current={i === stepIndex ? 'step' : undefined}>
              <span className="si-step-num">{i + 1}</span>
              <span className="si-step-label">{s.label}</span>
            </li>
          ))}
        </ol>
        <button type="button" className="ghost si-close" onClick={onCancel} aria-label="Close">
          <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <main className="si-body">
        {step === 'choose' && (
          <div className="si-choose" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
            <svg className="si-choose-art" viewBox="0 0 120 96" aria-hidden>
              <rect x="14" y="10" width="70" height="80" rx="6" className="paper back" />
              <rect x="30" y="4" width="70" height="80" rx="6" className="paper" />
              <path d="M44 56c8-18 18-24 26-14s14 4 18-6" className="pencil" />
              <circle cx="52" cy="26" r="7" className="pencil" />
            </svg>
            <label className={`si-choose-button${busy ? ' busy' : ''}`}>
              <input
                type="file"
                accept="image/*"
                data-testid="sketch-file-input"
                disabled={!!busy}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void loadFile(f)
                }}
              />
              {busy ? busy : 'Choose a scan or photo'}
            </label>
            <p className="si-hint">Pick your scanned drawing, or take a photo of it.</p>
            {error && (
              <p className="si-error" role="alert">
                {error}
              </p>
            )}
          </div>
        )}

        {step === 'region' && scan && (
          <>
            <div className="si-toolbar">
              <p className="si-hint">Drag over the part of your drawing that goes in this frame.</p>
              <div className="si-toolbar-buttons">
                <button type="button" aria-pressed={locked} onClick={toggleLock} data-testid="lock-aspect">
                  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
                    <rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor" />
                    <path
                      d={locked ? 'M8 11V8a4 4 0 0 1 8 0v3' : 'M8 11V8a4 4 0 0 1 7.5-2'}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                    />
                  </svg>
                  Frame shape
                </button>
                <button type="button" onClick={selectAll}>
                  Select all
                </button>
              </div>
            </div>
            {error && (
              <p className="si-error" role="alert">
                {error}
              </p>
            )}
            <RegionSelector preview={scan.preview} image={scan} rect={rect} aspect={locked ? aspect : null} onChange={setRect} />
          </>
        )}

        {step === 'clean' && (
          <>
            {cleaned ? (
              <>
                <p className="si-hint si-toolbar">This is how your sketch will look in the frame. Trace over it with ink!</p>
                <SketchPreview sketch={cleaned.bitmap} frameWidthPx={frameWidthPx} frameHeightPx={frameHeightPx} />
              </>
            ) : (
              <div className="si-busy" role="status">
                <span className="si-spinner" aria-hidden />
                {busy}
              </div>
            )}
          </>
        )}
      </main>

      <footer className="si-footer">
        {step === 'choose' ? (
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        ) : (
          <button type="button" onClick={back}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
              <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Back
          </button>
        )}
        {step === 'region' && (
          <button type="button" className="primary" onClick={runCleanUp} disabled={!!busy}>
            Clean up
          </button>
        )}
        {step === 'clean' && (
          <button
            type="button"
            className="primary"
            disabled={!cleaned}
            onClick={() => cleaned && onDone({ blob: cleaned.blob, widthPx: cleaned.widthPx, heightPx: cleaned.heightPx })}
          >
            Use sketch
          </button>
        )}
      </footer>
    </dialog>
  )
}
