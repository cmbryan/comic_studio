/**
 * Pointer policy: which pointers draw and which navigate. This is the hook point for the
 * PointerController ticket (#12: Pen Only vs finger/passive-stylus modes, palm guard, eraser end).
 * PointerRouter consults only these functions, so that work stays in this file.
 *
 * Current (M1) behaviour: any primary pointer that lands on the active frame in Draw Mode drives
 * the tool; pinch needs two non-mouse pointers; a pen stroke is never interrupted by touches.
 */

export type DrawPointerRole = 'tool' | 'navigate' | 'ignore'

export interface DrawPointerInfo {
  /** Pointer landed inside the active frame's bounds. */
  onActiveFrame: boolean
  /** Space is held (desktop pan). */
  spaceHeld: boolean
}

/** Role of a new single pointer in Draw Mode. */
export function classifyDrawPointer(e: PointerEvent, info: DrawPointerInfo): DrawPointerRole {
  if (e.pointerType === 'mouse' && e.button !== 0) return e.button === 1 ? 'navigate' : 'ignore'
  if (info.spaceHeld) return 'navigate'
  return info.onActiveFrame ? 'tool' : 'navigate'
}

/**
 * A second pointer arrived while a tool gesture is in progress. Return true to cancel the stroke and
 * start a two-finger pinch/pan; false to ignore the newcomer (e.g. resting fingers while using a pen).
 */
export function secondPointerCancelsTool(toolPointerType: string, newPointer: PointerEvent): boolean {
  return toolPointerType === 'touch' && newPointer.pointerType === 'touch'
}

/** Pointers that can take part in a two-finger pinch/pan. */
export function canPinch(e: PointerEvent): boolean {
  return e.pointerType === 'touch'
}

/** Movement (CSS px) below which a press counts as a tap rather than a drag. */
export function tapSlop(e: PointerEvent): number {
  return e.pointerType === 'mouse' ? 4 : 10
}
