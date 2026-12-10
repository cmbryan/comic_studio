import { describe, expect, it } from 'vitest'
import fixtureV0 from './__fixtures__/project-v0.json'
import fixtureV1 from './__fixtures__/project-v1.json'
import { createBubble, createFrame, createInkStroke, createProject } from './factories'
import type { MigrationRegistry } from './migrations'
import { parseProject, ProjectValidationError, serializeProject } from './validate'

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

/** Fake pre-release v0 → v1: `name` renamed to `title`, `safeMarginPx` added. */
const fakeRegistry: MigrationRegistry = {
  0: (doc) => {
    const { name, ...rest } = doc
    const pageConfig = { safeMarginPx: 75, ...(doc.pageConfig as object) }
    return { ...rest, title: name, pageConfig, schemaVersion: 1 }
  },
}

const expectInvalid = (raw: unknown, message: string | RegExp) => {
  expect(() => parseProject(raw)).toThrow(ProjectValidationError)
  expect(() => parseProject(raw)).toThrow(message)
}

describe('parseProject', () => {
  it('round-trips the fixture project (frames, ink, fills, bubbles, sketch, assets)', () => {
    const parsed = parseProject(clone(fixtureV1))
    expect(parsed).toEqual(fixtureV1)
    const again = parseProject(serializeProject(parsed))
    expect(again).toEqual(parsed)
    expect(again.pages[0].frames[0].inkStrokes[0].points[1]).toEqual({ x: 120.25, y: 110.5, pressure: 0.6 })
    expect(Object.keys(again.assets)).toHaveLength(2)
  })

  it('accepts projects built by the factories', () => {
    const p = createProject({ title: 'Fresh' })
    const frame = createFrame({ x: 0, y: 0, width: 100, height: 100 })
    frame.inkStrokes.push(createInkStroke([{ x: 1, y: 2, pressure: 0.5 }], { simulatedPressure: true }))
    p.pages[0].frames.push(frame)
    p.pages[0].bubbles.push(createBubble('speech', { x: 5, y: 5 }, { anchorFrameId: frame.id }))
    expect(parseProject(serializeProject(p))).toEqual(p)
  })

  it('rejects invalid JSON with a readable error', () => {
    expectInvalid('{"schemaVersion": 1, ', /not valid JSON/)
    expectInvalid('[]', 'project must be an object')
  })

  it('names the exact path of a bad field', () => {
    const bad = clone(fixtureV1)
    ;(bad.pages[0].frames[0].bounds as Record<string, unknown>).width = '12'
    expectInvalid(bad, 'pages[0].frames[0].bounds.width must be a number')

    const bad2 = clone(fixtureV1)
    ;(bad2.pages[0].frames[0].inkStrokes[0] as Record<string, unknown>).sizePreset = 'huge'
    expectInvalid(bad2, "pages[0].frames[0].inkStrokes[0].sizePreset must be one of 'fine', 'medium', 'thick'")

    const bad3 = clone(fixtureV1)
    delete (bad3 as Partial<typeof bad3>).pages
    expectInvalid(bad3, 'pages must be an array')

    const bad4 = clone(fixtureV1)
    ;(bad4.pages[0].bubbles[0] as Record<string, unknown>).tailTip = { x: 1 }
    expectInvalid(bad4, 'pages[0].bubbles[0].tailTip.y must be a number')
  })

  it('error message carries the error name', () => {
    const bad = clone(fixtureV1)
    ;(bad.pages[0].frames[0].bounds as Record<string, unknown>).width = null
    try {
      parseProject(bad)
      expect.unreachable()
    } catch (e) {
      expect(String(e)).toBe('ProjectValidationError: pages[0].frames[0].bounds.width must be a number')
    }
  })

  it('rejects a schemaVersion newer than supported', () => {
    expectInvalid({ ...clone(fixtureV1), schemaVersion: 99 }, /newer version of Comic Studio/)
  })

  it('rejects a missing schemaVersion', () => {
    const { schemaVersion: _, ...rest } = clone(fixtureV1)
    expectInvalid(rest, /schemaVersion/)
  })

  it('migrates a v0 fixture to v1 through the registry', () => {
    const migrated = parseProject(clone(fixtureV0), fakeRegistry)
    expect(migrated.schemaVersion).toBe(1)
    expect(migrated.title).toBe('Old Comic')
    expect(migrated.pageConfig.safeMarginPx).toBe(75)
    expect('name' in migrated).toBe(false)
  })

  it('reports a gap in the migration registry', () => {
    expectInvalid(clone(fixtureV0), 'No migration from schemaVersion 0 to 1')
  })
})
