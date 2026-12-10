import { describe, expect, it } from 'vitest'
import { createBubble, createFrame, createProject, pageTrimSize } from './factories'

describe('factories', () => {
  it('creates an A4 project at 300 DPI with spec defaults', () => {
    const p = createProject({ title: 'Space Dragons' })
    expect(p.schemaVersion).toBe(1)
    expect(p.pageConfig).toEqual({ widthPx: 2480, heightPx: 3508, dpi: 300, bleedPx: 38, safeMarginPx: 75 })
    expect(p.pages).toHaveLength(1)
    expect(p.pages[0].background.color).toBe('#FFFFFF')
  })

  it('supports presets and custom sizes', () => {
    expect(createProject({ preset: 'us-comic' }).pageConfig).toMatchObject({ widthPx: 1988, heightPx: 3075 })
    expect(createProject({ preset: 'square-zine' }).pageConfig).toMatchObject({ widthPx: 2400, heightPx: 2400 })
    expect(createProject({ widthPx: 1000, heightPx: 1500 }).pageConfig).toMatchObject({ widthPx: 1000, heightPx: 1500 })
  })

  it('frames default to 30% sketch opacity and identity content', () => {
    const f = createFrame({ x: 10, y: 20, width: 100, height: 50 })
    expect(f.sketch.opacity).toBe(0.3)
    expect(f.content).toEqual({ offsetX: 0, offsetY: 0, scale: 1 })
  })

  it('captions never have tails', () => {
    expect(createBubble('caption', { x: 0, y: 0 }, { tailTip: { x: 5, y: 5 } }).tailTip).toBeNull()
  })

  it('spread trim is double width', () => {
    const { pageConfig } = createProject()
    expect(pageTrimSize(pageConfig, 'spread')).toEqual({ width: 4960, height: 3508 })
  })
})
