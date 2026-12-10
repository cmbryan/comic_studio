/** Inline stroke icons (24×24, currentColor). Decorative: buttons carry their own text labels. */
import type { ReactNode } from 'react'

function Svg({ children, size = 24 }: { children: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}

export const IconHome = () => (
  <Svg><path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10v9.5h13V10" /></Svg>
)
export const IconUndo = () => (
  <Svg><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></Svg>
)
export const IconRedo = () => (
  <Svg><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></Svg>
)
export const IconPlus = () => (
  <Svg><path d="M12 5v14M5 12h14" /></Svg>
)
export const IconFrame = () => (
  <Svg><rect x="4" y="5" width="16" height="14" rx="1.5" /><path d="M12 9v6M9 12h6" /></Svg>
)
export const IconTemplates = () => (
  <Svg><rect x="3.5" y="3.5" width="7" height="7" rx="1" /><rect x="13.5" y="3.5" width="7" height="7" rx="1" /><rect x="3.5" y="13.5" width="17" height="7" rx="1" /></Svg>
)
export const IconPaint = () => (
  <Svg><path d="M4 20c2.5 0 4-1.5 4-3.5a2.5 2.5 0 0 0-5 0" /><path d="m8.5 15 11-11a1.4 1.4 0 0 1 2 2l-11 11" /></Svg>
)
export const IconMagnet = () => (
  <Svg><path d="M6 4v8a6 6 0 0 0 12 0V4" /><path d="M6 8h4M14 8h4M10 4v8a2 2 0 0 0 4 0V4" /></Svg>
)
export const IconFocus = () => (
  <Svg><path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" /><circle cx="12" cy="12" r="2.5" /></Svg>
)
export const IconCopy = () => (
  <Svg><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></Svg>
)
export const IconTrash = () => (
  <Svg><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></Svg>
)
export const IconForward = () => (
  <Svg><rect x="9" y="3.5" width="11.5" height="11.5" rx="1.5" /><path d="M6 9H4.5a1 1 0 0 0-1 1v9.5a1 1 0 0 0 1 1H14a1 1 0 0 0 1-1V18" /></Svg>
)
export const IconBackward = () => (
  <Svg><rect x="3.5" y="9" width="11.5" height="11.5" rx="1.5" strokeDasharray="0" /><path d="M9 6V4.5a1 1 0 0 1 1-1h9.5a1 1 0 0 1 1 1V14a1 1 0 0 1-1 1H18" /></Svg>
)
export const IconPage = () => (
  <Svg><rect x="6" y="3.5" width="12" height="17" rx="1.5" /></Svg>
)
export const IconSpread = () => (
  <Svg><rect x="2.5" y="5" width="19" height="14" rx="1.5" /><path d="M12 5v14" strokeDasharray="2 2" /></Svg>
)
export const IconBack = () => (
  <Svg><path d="M15 5 8 12l7 7" /></Svg>
)
export const IconNext = () => (
  <Svg><path d="m9 5 7 7-7 7" /></Svg>
)
export const IconImage = () => (
  <Svg><rect x="3.5" y="4.5" width="17" height="15" rx="1.5" /><circle cx="9" cy="10" r="1.8" /><path d="m4 18 5.5-5 4 3.5 2.5-2 4 3.5" /></Svg>
)
export const IconFullPage = () => (
  <Svg><rect x="6" y="3.5" width="12" height="17" rx="1.5" /><path d="M9 8h6M9 12h6M9 16h3" /></Svg>
)
