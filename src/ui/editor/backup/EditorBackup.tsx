/**
 * Editor backup UI (SPEC §5.11, #24), mounted in the TopBar: a compact "Back up" button and the gentle
 * reminder banner (floats under the top bar, dismissable). Both flush the autosaver first so the
 * .comic file has the latest edits.
 */
import { useState } from 'react'
import { BackupButton } from '../../backup/BackupButton'
import { BackupReminder } from '../../backup/BackupReminder'
import { useProjectStore } from '../../store/projectStore'
import { flushAutosave } from '../useAutosave'
import './EditorBackup.css'

export function EditorBackup() {
  const projectId = useProjectStore((s) => s.project?.id)
  const [backedUp, setBackedUp] = useState(false)
  if (!projectId) return null
  return (
    <>
      <BackupButton
        projectId={projectId}
        prepare={flushAutosave}
        className="editor-backup__button"
        onDone={(r) => r !== 'cancelled' && setBackedUp(true)}
      />
      {!backedUp && (
        <div className="editor-backup__reminder">
          <BackupReminder projectId={projectId} prepare={flushAutosave} onBackedUp={() => setBackedUp(true)} />
        </div>
      )}
    </>
  )
}
