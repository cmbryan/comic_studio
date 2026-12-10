/** Sketch control icons (24×24, currentColor, decorative). */
import type { ReactNode } from 'react'

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}

export const IconSketch = () => (
  <Svg><path d="M4 20l1.2-4.6L15.8 4.8a2 2 0 0 1 2.8 0l.6.6a2 2 0 0 1 0 2.8L8.6 18.8z" /><path d="M13.5 7l3.5 3.5" /><path d="M4 20h7" strokeDasharray="1.5 2.5" /></Svg>
)
export const IconLock = () => (
  <Svg><rect x="5" y="11" width="14" height="9.5" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></Svg>
)
export const IconUnlock = () => (
  <Svg><rect x="5" y="11" width="14" height="9.5" rx="2" /><path d="M8 11V8a4 4 0 0 1 7.6-1.8" /></Svg>
)
export const IconEye = () => (
  <Svg><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></Svg>
)
export const IconEyeOff = () => (
  <Svg><path d="M4 4l16 16" /><path d="M9.9 6A9.9 9.9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.6 3.4M6.4 7.6A16 16 0 0 0 2.5 12S6 18.5 12 18.5a9.5 9.5 0 0 0 4.3-1" /></Svg>
)
export const IconRotateLeft = () => (
  <Svg><path d="M4 4v5h5" /><path d="M4.6 14a8 8 0 1 0 1.6-7.3L4 9" /></Svg>
)
export const IconRotateRight = () => (
  <Svg><path d="M20 4v5h-5" /><path d="M19.4 14a8 8 0 1 1-1.6-7.3L20 9" /></Svg>
)
export const IconBigger = () => (
  <Svg><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21M10.5 7.5v6M7.5 10.5h6" /></Svg>
)
export const IconSmaller = () => (
  <Svg><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21M7.5 10.5h6" /></Svg>
)
export const IconFit = () => (
  <Svg><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /><rect x="8" y="8" width="8" height="8" rx="1" /></Svg>
)
export const IconMove = () => (
  <Svg><path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" /></Svg>
)
export const IconTrash = () => (
  <Svg><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13" /></Svg>
)
