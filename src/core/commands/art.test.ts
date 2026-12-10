import { describe, expect, it } from 'vitest'
import { INK_WIDTHS } from '../constants'
import { createFillAction, createFrame, createInkStroke, createProject } from '../factories'
import { contentToPage, scaleFrameFromCorner } from '../geometry'
import { strokeGeometry } from '../ink'
import type { ComicProject } from '../schema'
import { addFillAction, addFrame, addInkStroke, removeFillActions, removeInkStrokes } from './index'

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.freeze(o)
    for (const v of Object.values(o)) deepFreeze(v)
  }
  return o
}

const stroke = (x: number) => createInkStroke([{ x, y: 0, pressure: 0.5 }, { x: x + 10, y: 10, pressure: 0.5 }], { simulatedPressure: true })

function fixture(): { project: ComicProject; pageId: string; frameId: string } {
  const p = createProject({ widthPx: 1000, heightPx: 1500 })
  const pageId = p.pages[0].id
  const r = addFrame(p, pageId, { x: 100, y: 100, width: 400, height: 300 })
  return { project: deepFreeze(r.project), pageId, frameId: r.frameId }
}

const frameOf = (p: ComicProject, pageId: string, frameId: string) => p.pages.find((x) => x.id === pageId)!.frames.find((f) => f.id === frameId)!

describe('ink commands', () => {
  it('addInkStroke appends without mutating', () => {
    const { project, pageId, frameId } = fixture()
    const a = stroke(1)
    const b = stroke(2)
    const p1 = addInkStroke(addInkStroke(project, pageId, frameId, a), pageId, frameId, b)
    expect(frameOf(p1, pageId, frameId).inkStrokes).toEqual([a, b])
    expect(frameOf(project, pageId, frameId).inkStrokes).toEqual([])
  })

  it('removeInkStrokes removes several strokes at once; nothing to remove → same project', () => {
    const { project, pageId, frameId } = fixture()
    const s = [stroke(1), stroke(2), stroke(3)]
    let p = project
    for (const x of s) p = addInkStroke(p, pageId, frameId, x)
    p = deepFreeze(p)
    const p2 = removeInkStrokes(p, pageId, frameId, [s[0].id, s[2].id])
    expect(frameOf(p2, pageId, frameId).inkStrokes.map((x) => x.id)).toEqual([s[1].id])
    expect(removeInkStrokes(p, pageId, frameId, ['nope'])).toBe(p)
    expect(removeInkStrokes(p, pageId, frameId, [])).toBe(p)
  })
})

describe('fill commands', () => {
  it('addFillAction appends in order; removeFillActions by id', () => {
    const { project, pageId, frameId } = fixture()
    const f1 = createFillAction({ x: 5, y: 5 }, '#ff0000')
    const f2 = createFillAction({ x: 50, y: 5 }, '#00ff00')
    const p = deepFreeze(addFillAction(addFillAction(project, pageId, frameId, f1), pageId, frameId, f2))
    expect(frameOf(p, pageId, frameId).fills).toEqual([f1, f2])
    const p2 = removeFillActions(p, pageId, frameId, [f1.id])
    expect(frameOf(p2, pageId, frameId).fills).toEqual([f2])
    expect(removeFillActions(p, pageId, frameId, ['x'])).toBe(p)
  })
})

describe('corner scaling scales ink proportionally (#13 AC)', () => {
  it('stroke page positions and rendered width scale by k about the anchor corner', () => {
    const frame = createFrame({ x: 100, y: 100, width: 400, height: 300 })
    frame.content = { offsetX: 20, offsetY: 10, scale: 1.5 }
    const s = createInkStroke(
      [
        { x: 10, y: 20, pressure: 0.5 },
        { x: 200, y: 120, pressure: 0.5 },
      ],
      { sizePreset: 'thick', simulatedPressure: false },
    )
    frame.inkStrokes = [s]
    const k = 1.75
    const scaled = scaleFrameFromCorner(frame, 'se', k) // anchor = nw corner (100, 100)
    for (const pt of s.points) {
      const before = contentToPage(frame, pt)
      const after = contentToPage(scaled, pt)
      expect(after.x - 100).toBeCloseTo((before.x - 100) * k, 9)
      expect(after.y - 100).toBeCloseTo((before.y - 100) * k, 9)
    }
    // strokes themselves are unchanged (content coords); visible width = INK_WIDTHS × content.scale
    expect(scaled.inkStrokes).toBe(frame.inkStrokes)
    expect(scaled.content.scale).toBeCloseTo(frame.content.scale * k, 9)
    const geomWidthContent = strokeGeometry(s).bbox.height
    expect(geomWidthContent).toBeGreaterThan(0)
    expect(INK_WIDTHS.thick * scaled.content.scale).toBeCloseTo(INK_WIDTHS.thick * frame.content.scale * k, 9)
  })
})
