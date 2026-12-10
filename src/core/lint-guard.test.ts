/** AC #1: lint fails on a `document` reference inside src/core. */
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

describe('core lint guard', () => {
  const eslint = new ESLint()
  const lint = (code: string) => eslint.lintText(code, { filePath: 'src/core/__probe__.ts' })

  it('rejects DOM globals', async () => {
    const [r] = await lint('export const t = document.title\n')
    expect(r.messages.some((m) => m.ruleId === 'no-restricted-globals')).toBe(true)
  })

  it('rejects imports from outside core', async () => {
    const [r] = await lint("import { x } from '../../ui/thing'\nexport const y = x\n")
    expect(r.messages.some((m) => m.ruleId === 'no-restricted-imports')).toBe(true)
    const [r2] = await lint("import React from 'react'\nexport const y = React\n")
    expect(r2.messages.some((m) => m.ruleId === 'no-restricted-imports')).toBe(true)
  })

  it('accepts pure code', async () => {
    const [r] = await lint('export const add = (a: number, b: number): number => a + b\n')
    expect(r.errorCount).toBe(0)
  })
}, 30_000)
