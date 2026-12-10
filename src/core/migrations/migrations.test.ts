import { describe, expect, it } from 'vitest'
import { migrate, MigrationError, MIGRATIONS } from './index'

describe('migrate', () => {
  it('is a no-op at the current version', () => {
    const doc = { schemaVersion: 1, title: 'x' }
    expect(migrate(doc)).toBe(doc)
  })

  it('applies steps in order up to the target version', () => {
    const registry = {
      0: (d: Record<string, unknown>) => ({ ...d, schemaVersion: 1, steps: ['0→1'] }),
      1: (d: Record<string, unknown>) => ({ ...d, schemaVersion: 2, steps: [...(d.steps as string[]), '1→2'] }),
    }
    expect(migrate({ schemaVersion: 0 }, registry, 2)).toEqual({ schemaVersion: 2, steps: ['0→1', '1→2'] })
  })

  it('rejects steps that forget to bump schemaVersion', () => {
    expect(() => migrate({ schemaVersion: 0 }, { 0: (d) => d }, 1)).toThrow(MigrationError)
  })

  it('rejects newer and malformed versions', () => {
    expect(() => migrate({ schemaVersion: 2 })).toThrow(/newer version/)
    expect(() => migrate({ schemaVersion: '1' })).toThrow(/non-negative integer/)
  })

  it('has no steps yet (v1 is the first schema)', () => {
    expect(Object.keys(MIGRATIONS)).toEqual([])
  })
})
