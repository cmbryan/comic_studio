/**
 * CONTRACT (owner: sketch agent). Draw a frame's reference sketch in FRAME CONTENT coords with the
 * cyan tint and frame.sketch.opacity. Caller applied transform + clip and checks sketch.visible.
 * `image` is the decoded sketch asset. Screen only: never called during export.
 *
 * The cleaned grayscale sketch is drawn as SKETCH_TINT pencil whose alpha = 1 − luminance (white paper
 * fully transparent, so fills/background show through), times frame.sketch.opacity. The tinted version
 * is cached per image object (see sketchTint.ts).
 */
import type { ComicFrame } from '../core/schema'
import { getTintedSketch, type SketchImage } from './sketchTint'
import type { Ctx2D } from './types'

export { defaultSketchTransform, visibleContentRect } from '../core/image/placement'
export { getTintedSketch, type SketchImage } from './sketchTint'

export function drawSketch(ctx: Ctx2D, frame: ComicFrame, image: SketchImage): void {
  const t = frame.sketch.transform
  const tinted = getTintedSketch(image)
  ctx.save()
  ctx.globalAlpha *= frame.sketch.opacity
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(t.x, t.y)
  ctx.scale(t.scale, t.scale)
  ctx.translate(image.width / 2, image.height / 2)
  ctx.rotate((t.rotationDeg * Math.PI) / 180)
  ctx.drawImage(tinted, -image.width / 2, -image.height / 2, image.width, image.height)
  ctx.restore()
}
