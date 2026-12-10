/** "Bubble" button + menu with 4 big choices (#22). Self-contained: drop into the rail or the dock. */
import { useCallback, useState } from 'react'
import { Popover } from '../Popover'
import { addBubbleAction } from './bubbleActions'
import { BUBBLE_LABELS, BUBBLE_VARIANTS, BubbleIcon, IconBubble } from './BubbleIcons'
import './bubbles.css'

export function AddBubbleButton({ placement }: { placement: 'rail' | 'dock' }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <div className={`addbubble addbubble--${placement}`}>
      <button
        className={placement === 'rail' ? 'rail__btn' : 'addbubble__dockbtn'}
        aria-expanded={open}
        aria-label="Add bubble"
        data-popover-anchor
        onClick={() => setOpen((o) => !o)}
        data-testid="add-bubble"
      >
        <IconBubble />
        <span>Bubble</span>
      </button>
      <Popover open={open} onClose={close} label="Add a bubble" className="addbubble__popover">
        <p className="popover__title">Add a bubble</p>
        <div className="addbubble__grid">
          {BUBBLE_VARIANTS.map((v) => (
            <button
              key={v}
              className="addbubble__item"
              data-testid={`add-bubble-${v}`}
              onClick={() => {
                setOpen(false)
                addBubbleAction(v)
              }}
            >
              <BubbleIcon variant={v} size={44} />
              <span>{BUBBLE_LABELS[v]}</span>
            </button>
          ))}
        </div>
      </Popover>
    </div>
  )
}
