/** Small filled bubble pictures for the add menu and the bubble bar (currentColor). Decorative. */
import type { BubbleVariant } from '../../../core/schema'

export const BUBBLE_VARIANTS: readonly BubbleVariant[] = ['speech', 'thought', 'shout', 'caption']

export const BUBBLE_LABELS: Record<BubbleVariant, string> = {
  speech: 'Speech',
  thought: 'Thought',
  shout: 'Shout',
  caption: 'Caption',
}

function starPoints(cx: number, cy: number, n: number, outer: number, inner: number): string {
  const pts: string[] = []
  for (let i = 0; i < n * 2; i++) {
    const a = (Math.PI * i) / n - Math.PI / 2
    const r = i % 2 === 0 ? outer : inner
    pts.push(`${(cx + Math.cos(a) * r * 1.15).toFixed(2)},${(cy + Math.sin(a) * r * 0.85).toFixed(2)}`)
  }
  return pts.join(' ')
}

const SHOUT_POINTS = starPoints(12, 11, 11, 10.5, 6.5)

export function BubbleIcon({ variant, size = 24 }: { variant: BubbleVariant; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {variant === 'speech' && (
        <>
          <ellipse cx="12.5" cy="10" rx="9.5" ry="6.8" />
          <path d="M7.5 14.5 4.5 21.5 12 15.8Z" />
        </>
      )}
      {variant === 'thought' && (
        <>
          <circle cx="8" cy="10" r="4.4" />
          <circle cx="12.5" cy="7.2" r="4.6" />
          <circle cx="17" cy="10" r="4.4" />
          <circle cx="12.5" cy="12.3" r="4.4" />
          <circle cx="6" cy="18" r="1.9" />
          <circle cx="3.3" cy="21.3" r="1.2" />
        </>
      )}
      {variant === 'shout' && <polygon points={SHOUT_POINTS} />}
      {variant === 'caption' && <rect x="2.5" y="6" width="19" height="11" rx="1" />}
    </svg>
  )
}

export const IconPencil = () => (
  <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z" />
    <path d="m14 8 3 3" />
  </svg>
)

export const IconBubble = () => (
  <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinejoin="round" aria-hidden="true">
    <path d="M12 4c5 0 9 2.9 9 6.5S17 17 12 17c-.9 0-1.8-.1-2.6-.3L5 20l1-4.2C4.2 14.6 3 12.7 3 10.5 3 6.9 7 4 12 4Z" />
  </svg>
)
