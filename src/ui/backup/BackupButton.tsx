import { useEffect, useRef, useState } from 'react'
import { backupProject, type BackupResult } from '../../storage/backup'
import { CheckIcon, CloudIcon } from '../home/icons'
import './backup.css'

type Status = 'idle' | 'working' | 'done' | 'error'

export interface BackupButtonProps {
  projectId: string
  /** Run before building the file, e.g. the editor's `autosaver.flush()`. */
  prepare?: () => Promise<void>
  onDone?: (result: BackupResult) => void
  /** Highlight (accent) style, e.g. when a reminder is due. */
  emphasis?: boolean
  /** Visible label; defaults to "Back up". */
  label?: string
  className?: string
}

/** "Back up" → .comic via the share sheet (Drive etc.), or a download if sharing files is unsupported. */
export function BackupButton({ projectId, prepare, onDone, emphasis, label = 'Back up', className }: BackupButtonProps) {
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState<string>()
  const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(resetTimer.current), [])

  const run = async () => {
    setStatus('working')
    setError(undefined)
    try {
      await prepare?.()
      const result = await backupProject(projectId)
      setStatus(result === 'cancelled' ? 'idle' : 'done')
      if (result !== 'cancelled') resetTimer.current = setTimeout(() => setStatus('idle'), 2500)
      onDone?.(result)
    } catch (e) {
      setStatus('error')
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const text = status === 'working' ? 'Packing…' : status === 'done' ? 'Backed up' : status === 'error' ? 'Try again' : label
  const classes = ['backup-button', emphasis && status === 'idle' ? 'primary' : '', className ?? ''].filter(Boolean).join(' ')
  return (
    <button
      type="button"
      className={classes}
      onClick={run}
      disabled={status === 'working'}
      title={error ? `Backup didn't work: ${error}` : 'Save a copy of this comic outside the app'}
      aria-live="polite"
    >
      {status === 'done' ? <CheckIcon /> : <CloudIcon />}
      <span>{text}</span>
    </button>
  )
}
