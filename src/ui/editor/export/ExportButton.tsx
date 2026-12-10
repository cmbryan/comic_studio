/**
 * "Export" button (top bar) + sheet (SPEC §5.12): this page as PNG, or the whole comic as a
 * print-shop PDF. Shows progress (page X of N) with Cancel, then Download / Share.
 * Self-contained: reads the project + current page from the stores at click time.
 */
import { useEffect, useId, useRef, useState } from 'react'
import { ExportCancelledError, exportComicPdf, exportPagePng, type ExportFile, type ExportJob } from '../../../render/exportClient'
import { downloadBlob } from '../../../storage/backup'
import { Dialog } from '../../home/Dialog'
import { useEditorStore } from '../../store/editorStore'
import { useProjectStore } from '../../store/projectStore'
import './export.css'

type Kind = 'png' | 'pdf'

type Status =
  | { state: 'choose' }
  | { state: 'working'; kind: Kind; done: number; total: number }
  | { state: 'ready'; kind: Kind; file: ExportFile }
  | { state: 'error'; kind: Kind; message: string }

const IconExport = () => (
  <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M7 9V4h10v5" />
    <rect x="3.5" y="9" width="17" height="8" rx="1.5" />
    <path d="M7 14h10v6H7z" />
  </svg>
)

function shareableFile(file: ExportFile): File | undefined {
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return undefined
  const f = new File([file.blob], file.filename, { type: file.blob.type })
  return navigator.canShare({ files: [f] }) ? f : undefined
}

export function ExportButton() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="export-button" onClick={() => setOpen(true)} data-testid="export-open" title="Print or save your comic">
        <IconExport />
        <span>Export</span>
      </button>
      {open && <ExportSheet onClose={() => setOpen(false)} />}
    </>
  )
}

function ExportSheet({ onClose }: { onClose: () => void }) {
  const id = useId()
  const [status, setStatus] = useState<Status>({ state: 'choose' })
  const job = useRef<ExportJob<ExportFile> | undefined>(undefined)
  useEffect(() => () => job.current?.cancel(), [])

  const start = (kind: Kind) => {
    const project = useProjectStore.getState().project
    const pageId = useEditorStore.getState().currentPageId ?? project?.pages[0]?.id
    if (!project || !pageId) return
    const total = kind === 'pdf' ? 0 : 1
    setStatus({ state: 'working', kind, done: 0, total })
    const j =
      kind === 'png'
        ? exportPagePng(project, pageId)
        : exportComicPdf(project, (p) => setStatus((s) => (s.state === 'working' ? { ...s, ...p } : s)))
    job.current = j
    j.promise.then(
      (file) => {
        if (job.current === j) setStatus({ state: 'ready', kind, file })
      },
      (e: unknown) => {
        if (e instanceof ExportCancelledError || job.current !== j) return
        setStatus({ state: 'error', kind, message: e instanceof Error ? e.message : String(e) })
      },
    )
  }

  const cancel = () => {
    job.current?.cancel()
    job.current = undefined
    setStatus({ state: 'choose' })
  }

  const close = () => {
    job.current?.cancel()
    job.current = undefined
    onClose()
  }

  return (
    <Dialog onClose={close} labelledBy={`${id}-title`} className="export-sheet">
      <div className="export-sheet__body" data-testid="export-sheet">
        <h2 id={`${id}-title`}>Export your comic</h2>
        {status.state === 'choose' && (
          <>
            <div className="export-options">
              <button className="export-option" onClick={() => start('png')} data-testid="export-png">
                <strong>This page as a picture (PNG)</strong>
                <span>Good for showing one page to friends or printing it at home.</span>
              </button>
              <button className="export-option" onClick={() => start('pdf')} data-testid="export-pdf">
                <strong>Whole comic as PDF (for printing)</strong>
                <span>Every page in one file for a print shop. It includes a little extra art around the edges (bleed) so nothing white shows after cutting.</span>
              </button>
            </div>
            <div className="export-actions">
              <button className="ghost" onClick={close}>Close</button>
            </div>
          </>
        )}
        {status.state === 'working' && <Working status={status} onCancel={cancel} />}
        {status.state === 'ready' && <Ready kind={status.kind} file={status.file} onBack={cancel} onClose={close} />}
        {status.state === 'error' && (
          <>
            <p className="export-error" role="alert">Oops, that didn't work: {status.message}</p>
            <div className="export-actions">
              <button className="ghost" onClick={close}>Close</button>
              <button className="primary" onClick={() => start(status.kind)}>Try again</button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  )
}

function Working({ status, onCancel }: { status: Extract<Status, { state: 'working' }>; onCancel: () => void }) {
  const label =
    status.kind === 'png'
      ? 'Making your picture…'
      : status.total > 0
        ? `Making page ${Math.min(status.done + 1, status.total)} of ${status.total}…`
        : 'Getting ready…'
  return (
    <div className="export-working" aria-live="polite">
      <p data-testid="export-progress-label">{label}</p>
      <progress
        className="export-progress"
        max={status.total || 1}
        value={status.kind === 'png' ? undefined : status.done}
        data-testid="export-progress"
      />
      <div className="export-actions">
        <button onClick={onCancel} data-testid="export-cancel">Cancel</button>
      </div>
    </div>
  )
}

function Ready({ kind, file, onBack, onClose }: { kind: Kind; file: ExportFile; onBack: () => void; onClose: () => void }) {
  const [shareFile] = useState(() => shareableFile(file))
  const [note, setNote] = useState<string>()
  const share = async () => {
    if (!shareFile) return
    try {
      await navigator.share({ files: [shareFile], title: file.filename })
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return
      downloadBlob(file.blob, file.filename)
      setNote('Sharing didn’t work, so we saved it to your downloads instead.')
    }
  }
  const sizeMb = file.blob.size / (1024 * 1024)
  return (
    <div
      className="export-ready"
      data-testid="export-ready"
      data-ms={Math.round(file.ms)}
      data-render-ms={file.renderMs === undefined ? undefined : Math.round(file.renderMs)}
      data-encode-ms={file.encodeMs === undefined ? undefined : Math.round(file.encodeMs)}
    >
      <p>
        {kind === 'pdf' ? 'Your PDF is ready!' : 'Your picture is ready!'}{' '}
        <span className="export-file">
          {file.filename} · {sizeMb >= 0.1 ? `${sizeMb.toFixed(1)} MB` : `${Math.ceil(file.blob.size / 1024)} KB`}
        </span>
      </p>
      {note && <p className="export-note">{note}</p>}
      <div className="export-actions">
        <button className="ghost" onClick={onBack}>Back</button>
        {shareFile && (
          <button onClick={share} data-testid="export-share">Share</button>
        )}
        <button
          className="primary"
          data-testid="export-download"
          onClick={() => {
            downloadBlob(file.blob, file.filename)
            onClose()
          }}
        >
          Download
        </button>
      </div>
    </div>
  )
}
