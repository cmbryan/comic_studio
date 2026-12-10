/** Friendly "Edited …" text for project cards. */
const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const dateFmt = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' })

export function formatEdited(iso: string, now: Date = new Date()): string {
  const then = new Date(iso)
  const secs = Math.round((now.getTime() - then.getTime()) / 1000)
  if (secs < 60) return 'Edited just now'
  const mins = Math.round(secs / 60)
  if (mins < 60) return `Edited ${rtf.format(-mins, 'minute')}`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `Edited ${rtf.format(-hours, 'hour')}`
  const days = Math.round(hours / 24)
  if (days < 7) return `Edited ${rtf.format(-days, 'day')}`
  return `Edited ${dateFmt.format(then)}`
}

export const pageCountLabel = (n: number): string => (n === 1 ? '1 page' : `${n} pages`)
