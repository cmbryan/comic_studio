/**
 * Schema migrations (SPEC §4). `MIGRATIONS[n]` upgrades a raw project document from
 * schemaVersion n to n + 1. Migrations work on untyped JSON: validation runs afterwards.
 *
 * To bump the schema: add `MIGRATIONS[current] = (doc) => ({ ...doc, schemaVersion: current + 1, ... })`,
 * bump CURRENT_SCHEMA_VERSION, add a fixture of the old version and a test.
 */
import { CURRENT_SCHEMA_VERSION } from '../schema'

export type RawDocument = Record<string, unknown>
export type Migration = (doc: RawDocument) => RawDocument
export type MigrationRegistry = Readonly<Record<number, Migration>>

/** v1 is the first released schema, so there is nothing to migrate yet. */
export const MIGRATIONS: MigrationRegistry = {}

export class MigrationError extends Error {
  override name = 'MigrationError'
}

/**
 * Upgrade `doc` to `targetVersion` by applying registry steps in order.
 * Throws MigrationError for missing/invalid versions, versions newer than supported, or gaps in the registry.
 */
export function migrate(
  doc: RawDocument,
  registry: MigrationRegistry = MIGRATIONS,
  targetVersion: number = CURRENT_SCHEMA_VERSION,
): RawDocument {
  const from = doc.schemaVersion
  if (typeof from !== 'number' || !Number.isInteger(from) || from < 0) {
    throw new MigrationError('schemaVersion must be a non-negative integer')
  }
  let version = from
  if (version > targetVersion) {
    throw new MigrationError(
      `This comic was made with a newer version of Comic Studio (schemaVersion ${version}; this app supports up to ${targetVersion}). Please update the app.`,
    )
  }
  let out = doc
  while (version < targetVersion) {
    const step = registry[version]
    if (!step) throw new MigrationError(`No migration from schemaVersion ${version} to ${version + 1}`)
    out = step(out)
    if (out.schemaVersion !== version + 1) {
      throw new MigrationError(`Migration from schemaVersion ${version} did not produce schemaVersion ${version + 1}`)
    }
    version = version + 1
  }
  return out
}
