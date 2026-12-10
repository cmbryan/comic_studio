/** App settings sheet (SPEC §5.5): Pen Only (Auto/On/Off), tap gestures, snapping. localStorage only. */
import { useEffect, useRef } from 'react'
import { updateSettings, usePenSeen, useSettings, type AppSettings } from '../../settings'
import './tools.css'

const PEN_ONLY: { id: AppSettings['penOnly']; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'on', label: 'On' },
  { id: 'off', label: 'Off' },
]

export function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const settings = useSettings()
  const penSeen = usePenSeen()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  return (
    <dialog ref={ref} className="sheet settings" onClose={onClose} onCancel={onClose} onKeyDown={(e) => e.stopPropagation()} aria-label="Settings" data-testid="settings-sheet">
      <h2>Settings</h2>

      <section className="settings__row">
        <div>
          <h3 className="settings__name">Pen Only</h3>
          <p className="settings__hint">
            Pen draws, fingers move and zoom.{' '}
            {settings.penOnly === 'auto' && (penSeen ? 'A pen was found, so it is on.' : 'No pen found yet, so fingers draw.')}
          </p>
        </div>
        <div className="tools__segmented" role="radiogroup" aria-label="Pen Only">
          {PEN_ONLY.map((o) => (
            <button
              key={o.id}
              role="radio"
              aria-checked={settings.penOnly === o.id}
              className={settings.penOnly === o.id ? 'active' : ''}
              onClick={() => updateSettings({ penOnly: o.id })}
              data-testid={`setting-pen-${o.id}`}
            >
              {o.label}
            </button>
          ))}
        </div>
      </section>

      <Toggle
        name="Tap gestures"
        hint="Two-finger tap = undo, three-finger tap = redo."
        on={settings.tapGestures}
        onChange={(v) => updateSettings({ tapGestures: v })}
        testId="setting-tap-gestures"
      />
      <Toggle name="Snapping" hint="Frames snap to edges and guides." on={settings.snapping} onChange={(v) => updateSettings({ snapping: v })} testId="setting-snapping" />

      <div className="settings__actions">
        <button className="primary" onClick={onClose} data-testid="settings-done">
          Done
        </button>
      </div>
    </dialog>
  )
}

function Toggle({ name, hint, on, onChange, testId }: { name: string; hint: string; on: boolean; onChange: (v: boolean) => void; testId: string }) {
  return (
    <section className="settings__row">
      <div>
        <h3 className="settings__name">{name}</h3>
        <p className="settings__hint">{hint}</p>
      </div>
      <button role="switch" aria-checked={on} aria-label={name} className={`settings__switch${on ? ' active' : ''}`} onClick={() => onChange(!on)} data-testid={testId}>
        {on ? 'On' : 'Off'}
      </button>
    </section>
  )
}
