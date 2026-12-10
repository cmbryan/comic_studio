/**
 * Runtime validation + migration for persisted project JSON (SPEC §4, §5.11).
 * Hand-written so errors read like `pages[2].frames[0].bounds.width must be a number`.
 * Checks structure and types only (not referential integrity): a dangling reference must never lock
 * the user out of their own comic.
 */
import { migrate, MigrationError, type MigrationRegistry, MIGRATIONS } from './migrations'
import { type ComicProject, CURRENT_SCHEMA_VERSION } from './schema'

export class ProjectValidationError extends Error {
  override name = 'ProjectValidationError'
}

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

const at = (path: string, key: string): string => (path ? `${path}.${key}` : key)

function fail(path: string, msg: string): never {
  throw new ProjectValidationError(`${path} ${msg}`)
}

function obj(v: unknown, path: string): Obj {
  if (!isObj(v)) fail(path, 'must be an object')
  return v
}

function arr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) fail(path, 'must be an array')
  return v
}

function str(o: Obj, key: string, path: string, opts: { nonEmpty?: boolean } = {}): string {
  const v = o[key]
  if (typeof v !== 'string') fail(at(path, key), 'must be a string')
  if (opts.nonEmpty && v.length === 0) fail(at(path, key), 'must not be empty')
  return v
}

function num(o: Obj, key: string, path: string, opts: { min?: number; max?: number; positive?: boolean } = {}): number {
  const v = o[key]
  const p = at(path, key)
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(p, 'must be a number')
  if (opts.positive && v <= 0) fail(p, 'must be greater than 0')
  if (opts.min !== undefined && v < opts.min) fail(p, `must be at least ${opts.min}`)
  if (opts.max !== undefined && v > opts.max) fail(p, `must be at most ${opts.max}`)
  return v
}

function bool(o: Obj, key: string, path: string): boolean {
  const v = o[key]
  if (typeof v !== 'boolean') fail(at(path, key), 'must be true or false')
  return v
}

function oneOf<T extends string>(o: Obj, key: string, path: string, allowed: readonly T[]): T {
  const v = o[key]
  if (typeof v !== 'string' || !allowed.includes(v as T)) {
    fail(at(path, key), `must be one of ${allowed.map((a) => `'${a}'`).join(', ')}`)
  }
  return v as T
}

function optStr(o: Obj, key: string, path: string): void {
  if (o[key] !== undefined && typeof o[key] !== 'string') fail(at(path, key), 'must be a string if present')
}

function isoDate(o: Obj, key: string, path: string): void {
  const v = str(o, key, path)
  if (Number.isNaN(Date.parse(v))) fail(at(path, key), 'must be an ISO date string')
}

function point(v: unknown, path: string): void {
  const p = obj(v, path)
  num(p, 'x', path)
  num(p, 'y', path)
}

function id(o: Obj, path: string): void {
  str(o, 'id', path, { nonEmpty: true })
}

function validateFrame(v: unknown, path: string): void {
  const f = obj(v, path)
  id(f, path)

  const b = obj(f.bounds, `${path}.bounds`)
  num(b, 'x', `${path}.bounds`)
  num(b, 'y', `${path}.bounds`)
  num(b, 'width', `${path}.bounds`, { min: 0 })
  num(b, 'height', `${path}.bounds`, { min: 0 })

  const border = obj(f.border, `${path}.border`)
  bool(border, 'visible', `${path}.border`)
  str(border, 'color', `${path}.border`)
  num(border, 'widthPx', `${path}.border`, { min: 0 })

  const c = obj(f.content, `${path}.content`)
  num(c, 'offsetX', `${path}.content`)
  num(c, 'offsetY', `${path}.content`)
  num(c, 'scale', `${path}.content`, { positive: true })

  const sp = `${path}.sketch`
  const s = obj(f.sketch, sp)
  bool(s, 'visible', sp)
  num(s, 'opacity', sp, { min: 0, max: 1 })
  bool(s, 'locked', sp)
  optStr(s, 'assetId', sp)
  const t = obj(s.transform, `${sp}.transform`)
  num(t, 'x', `${sp}.transform`)
  num(t, 'y', `${sp}.transform`)
  num(t, 'scale', `${sp}.transform`, { positive: true })
  num(t, 'rotationDeg', `${sp}.transform`)

  arr(f.fills, `${path}.fills`).forEach((fv, i) => {
    const fp = `${path}.fills[${i}]`
    const fill = obj(fv, fp)
    id(fill, fp)
    point(fill.seed, `${fp}.seed`)
    str(fill, 'color', fp)
  })

  arr(f.inkStrokes, `${path}.inkStrokes`).forEach((sv, i) => {
    const kp = `${path}.inkStrokes[${i}]`
    const stroke = obj(sv, kp)
    id(stroke, kp)
    str(stroke, 'color', kp)
    oneOf(stroke, 'sizePreset', kp, ['fine', 'medium', 'thick'])
    bool(stroke, 'simulatedPressure', kp)
    arr(stroke.points, `${kp}.points`).forEach((pv, j) => {
      const pp = `${kp}.points[${j}]`
      const pt = obj(pv, pp)
      num(pt, 'x', pp)
      num(pt, 'y', pp)
      num(pt, 'pressure', pp, { min: 0, max: 1 })
    })
  })
}

function validateBubble(v: unknown, path: string): void {
  const b = obj(v, path)
  id(b, path)
  oneOf(b, 'variant', path, ['speech', 'thought', 'shout', 'caption'])
  str(b, 'text', path)
  oneOf(b, 'sizePreset', path, ['small', 'normal', 'big'])
  num(b, 'width', path, { positive: true })
  num(b, 'x', path)
  num(b, 'y', path)
  const anchor = b.anchorFrameId
  if (anchor !== undefined && anchor !== null && typeof anchor !== 'string') {
    fail(`${path}.anchorFrameId`, 'must be a string or null')
  }
  if (b.tailTip !== undefined && b.tailTip !== null) point(b.tailTip, `${path}.tailTip`)
}

/** Validate an already-migrated document against the current schema. Returns it typed. */
export function validateProject(raw: unknown): ComicProject {
  const p = obj(raw, 'project')
  const root = ''
  if (p.schemaVersion !== CURRENT_SCHEMA_VERSION) fail('schemaVersion', `must be ${CURRENT_SCHEMA_VERSION}`)
  str(p, 'id', root, { nonEmpty: true })
  str(p, 'title', root)
  isoDate(p, 'createdAt', root)
  isoDate(p, 'updatedAt', root)

  const cp = 'pageConfig'
  const cfg = obj(p.pageConfig, cp)
  num(cfg, 'widthPx', cp, { positive: true })
  num(cfg, 'heightPx', cp, { positive: true })
  num(cfg, 'dpi', cp, { positive: true })
  num(cfg, 'bleedPx', cp, { min: 0 })
  num(cfg, 'safeMarginPx', cp, { min: 0 })

  const assets = obj(p.assets, 'assets')
  for (const [key, av] of Object.entries(assets)) {
    const ap = `assets['${key}']`
    const a = obj(av, ap)
    if (str(a, 'id', ap) !== key) fail(`${ap}.id`, 'must match its key')
    oneOf(a, 'mime', ap, ['image/jpeg', 'image/png'])
    num(a, 'widthPx', ap, { positive: true })
    num(a, 'heightPx', ap, { positive: true })
  }

  arr(p.pages, 'pages').forEach((pv, i) => {
    const pp = `pages[${i}]`
    const page = obj(pv, pp)
    id(page, pp)
    oneOf(page, 'layout', pp, ['single', 'spread'])
    const bg = obj(page.background, `${pp}.background`)
    const bgType = oneOf(bg, 'type', `${pp}.background`, ['solid', 'image'])
    str(bg, 'color', `${pp}.background`)
    optStr(bg, 'assetId', `${pp}.background`)
    if (bgType === 'image' && typeof bg.assetId !== 'string') {
      fail(`${pp}.background.assetId`, "is required when type is 'image'")
    }
    arr(page.frames, `${pp}.frames`).forEach((fv, j) => validateFrame(fv, `${pp}.frames[${j}]`))
    arr(page.bubbles, `${pp}.bubbles`).forEach((bv, j) => validateBubble(bv, `${pp}.bubbles[${j}]`))
  })
  return p as unknown as ComicProject
}

/**
 * Parse a persisted project: JSON text or an already-parsed object. Runs migrations, then validates.
 * Throws ProjectValidationError with a readable message on any problem.
 */
export function parseProject(raw: unknown, registry: MigrationRegistry = MIGRATIONS): ComicProject {
  let doc = raw
  if (typeof raw === 'string') {
    try {
      doc = JSON.parse(raw)
    } catch (e) {
      throw new ProjectValidationError(`project file is not valid JSON (${(e as Error).message})`)
    }
  }
  if (!isObj(doc)) throw new ProjectValidationError('project must be an object')
  try {
    doc = migrate(doc, registry)
  } catch (e) {
    if (e instanceof MigrationError) throw new ProjectValidationError(e.message)
    throw e
  }
  return validateProject(doc)
}

/** Stable JSON form used for `.comic` files. */
export function serializeProject(project: ComicProject): string {
  return JSON.stringify(project)
}
