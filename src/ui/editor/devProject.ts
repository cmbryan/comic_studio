/** Demo project for `#/project/new-dev`: a 2+1 page with some test ink, plus an empty spread. */
import * as cmd from '../../core/commands'
import { createInkStroke, createProject } from '../../core/factories'
import type { ComicProject, InkPoint } from '../../core/schema'

function circle(cx: number, cy: number, r: number, n = 48): InkPoint[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = (i / n) * Math.PI * 2
    return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, pressure: 0.5 }
  })
}

export function createDevProject(): ComicProject {
  let p = createProject({ title: 'Dev Comic' })
  p = cmd.applyFrameTemplate(p, p.pages[0].id, 'two-plus-one')
  // test art in the first frame (content coords): a smiley, so crops/scales are easy to verify
  const f = p.pages[0].frames[0]
  const cx = f.bounds.width / 2
  const cy = f.bounds.height / 2
  const r = Math.min(cx, cy) * 0.7
  const strokes = [
    createInkStroke(circle(cx, cy, r), { sizePreset: 'thick', simulatedPressure: true }),
    createInkStroke(circle(cx - r * 0.35, cy - r * 0.25, r * 0.1, 16), { sizePreset: 'medium', simulatedPressure: true }),
    createInkStroke(circle(cx + r * 0.35, cy - r * 0.25, r * 0.1, 16), { sizePreset: 'medium', simulatedPressure: true }),
    createInkStroke(
      Array.from({ length: 21 }, (_, i) => {
        const a = Math.PI * (0.15 + (0.7 * i) / 20)
        return { x: cx + Math.cos(a) * r * 0.55, y: cy + Math.sin(a) * r * 0.55, pressure: 0.5 }
      }),
      { sizePreset: 'medium', color: '#d7263d', simulatedPressure: true },
    ),
  ]
  p = cmd.updateFrame(p, p.pages[0].id, { ...f, inkStrokes: strokes })
  const spread = cmd.addPage(p, 'spread')
  p = cmd.applyFrameTemplate(spread.project, spread.pageId, 'two-row')
  return p
}
