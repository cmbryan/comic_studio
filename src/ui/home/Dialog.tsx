import { type ReactNode, useEffect, useRef } from 'react'

/** Modal sheet using the shared `dialog.sheet` style. Escape / backdrop-close call `onClose`. */
export function Dialog({
  onClose,
  labelledBy,
  className,
  children,
}: {
  onClose: () => void
  labelledBy: string
  className?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
    return () => d?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={className ? `sheet ${className}` : 'sheet'}
      aria-labelledby={labelledBy}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      {children}
    </dialog>
  )
}
