/** Initial sketch placement inside a frame (SPEC §5.6 step 4). */
import type { ComicFrame, Rect, SketchTransform } from '../schema'
import { coverFit } from './region'

/** The part of the frame's content space visible through its bounds (SPEC §3), in content coords. */
export function visibleContentRect(frame: Pick<ComicFrame, 'bounds' | 'content'>): Rect {
  const { bounds, content } = frame
  return {
    x: -content.offsetX / content.scale,
    y: -content.offsetY / content.scale,
    width: bounds.width / content.scale,
    height: bounds.height / content.scale,
  }
}

/**
 * Transform that makes an `imageW`×`imageH` sketch cover the frame's visible content area, centered,
 * unrotated. A free-aspect crop therefore overflows the frame along one axis (re-placeable later).
 */
export function defaultSketchTransform(
  frame: Pick<ComicFrame, 'bounds' | 'content'>,
  imageW: number,
  imageH: number,
): SketchTransform {
  const placed = coverFit({ width: imageW, height: imageH }, visibleContentRect(frame))
  return { x: placed.x, y: placed.y, scale: placed.width / imageW, rotationDeg: 0 }
}
