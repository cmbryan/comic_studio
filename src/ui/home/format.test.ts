import { describe, expect, it } from 'vitest'
import { formatEdited, pageCountLabel } from './format'

describe('formatEdited', () => {
  const now = new Date('2026-06-15T12:00:00Z')
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString()

  it('uses friendly relative times', () => {
    expect(formatEdited(ago(10_000), now)).toBe('Edited just now')
    expect(formatEdited(ago(5 * 60_000), now)).toBe('Edited 5 minutes ago')
    expect(formatEdited(ago(3 * 3600_000), now)).toBe('Edited 3 hours ago')
    expect(formatEdited(ago(24 * 3600_000), now)).toBe('Edited yesterday')
    expect(formatEdited('2026-01-02T12:00:00Z', now)).toBe('Edited Jan 2, 2026')
  })

  it('pluralizes pages', () => {
    expect(pageCountLabel(1)).toBe('1 page')
    expect(pageCountLabel(4)).toBe('4 pages')
  })
})
