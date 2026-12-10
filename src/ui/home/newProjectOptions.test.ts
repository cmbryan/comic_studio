import { describe, expect, it } from 'vitest'
import { createProject } from '../../core/factories'
import { newProjectOptions } from './NewProjectDialog'

const base = { title: 'X', customWidthIn: 5, customHeightIn: 7, dpi: 300, bleedIn: 0.125 }

describe('newProjectOptions', () => {
  it('uses preset sizes at 300 DPI with spec defaults', () => {
    const p = createProject(newProjectOptions({ ...base, size: 'us-comic' }))
    expect(p.pageConfig).toEqual({ widthPx: 1988, heightPx: 3075, dpi: 300, bleedPx: 38, safeMarginPx: 75 })
  })

  it('converts custom inches to px at the chosen DPI', () => {
    expect(newProjectOptions({ ...base, size: 'custom' })).toMatchObject({ widthPx: 1500, heightPx: 2100 })
    expect(newProjectOptions({ ...base, size: 'square-zine', dpi: 600, bleedIn: 0.25 })).toMatchObject({
      widthPx: 4800,
      heightPx: 4800,
      bleedPx: 150,
      safeMarginPx: 150,
    })
  })
})
