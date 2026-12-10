/**
 * CONTRACT (owner: sketch agent). Draw a frame's reference sketch in FRAME CONTENT coords with the
 * cyan tint and frame.sketch.opacity. Caller applied transform + clip and checks sketch.visible.
 * `image` is the decoded sketch asset. Screen only: never called during export.
 * Phase-0 stub: untinted image.
 */
import type { ComicFrame } from '../core/schema'
import type { Ctx2D } from './types'

export function drawSketch(ctx: Ctx2D, frame: ComicFrame, image: CanvasImageSource & { width: number; height: number }): void {
  const t = frame.sketch.transform
  ctx.save()
  ctx.globalAlpha = frame.sketch.opacity
  ctx.translate(t.x, t.y)
  ctx.scale(t.scale, t.scale)
  ctx.translate(image.width / 2, image.height / 2)
  ctx.rotate((t.rotationDeg * Math.PI) / 180)
  ctx.drawImage(image, -image.width / 2, -image.height / 2)
  ctx.restore()
}
