import {
  TABLE_ORDER,
  type AuthUser,
  type Row,
  type SeedWorld,
  type TableName,
} from "./types"

export type SeedTarget = {
  readonly label: string
  /** Delete the organisations this world owns, cascading to everything below. */
  reset: (slugs: string[]) => Promise<void>
  /** Returns placeholder id -> real id for every identity in the world. */
  ensureAuthUsers: (users: AuthUser[]) => Promise<Record<string, string>>
  insert: (table: TableName, rows: Row[]) => Promise<void>
  count: (table: TableName, orgIds: string[]) => Promise<number>
  begin: () => Promise<void>
  commit: () => Promise<void>
  /** Undo everything since reset(); only a transactional target has one. */
  rollback?: () => Promise<void>
  close: () => Promise<void>
}

/**
 * Emits rows so that anything referenced from inside the same table comes
 * first: a renewal after the contract it replaced, a replacement cheque before
 * the bounced cheque that points at it. Without this the ordering only happens
 * to work while a table fits in one chunk.
 */
export const orderByDependency = (rows: Row[], refKey: string): Row[] => {
  const byId = new Map(rows.map((row) => [row.id as string, row]))
  const seen = new Set<string>()
  const ordered: Row[] = []

  const visit = (row: Row): void => {
    const id = row.id as string
    if (seen.has(id)) return
    seen.add(id)
    const reference = row[refKey]
    if (typeof reference === "string") {
      const parent = byId.get(reference)
      if (parent) visit(parent)
    }
    ordered.push(row)
  }

  rows.forEach(visit)
  return ordered
}

const SELF_REFERENCES: Partial<Record<TableName, string>> = {
  contracts: "renewed_from_contract_id",
  cheques: "replaced_by_cheque_id",
  // 0056: a recurring expense's occurrences name their template
  expenses: "recurrence_parent_id",
}

/**
 * Supabase mints its own auth.users ids, so every id the world invented for a
 * staff or portal identity has to be rewritten wherever it appears — as a
 * users.id, a payments.received_by, an owners.portal_user_id. Walking the
 * values is cheaper and far harder to get wrong than listing the columns.
 */
const remapIds = (rows: Row[], map: Record<string, string>): void => {
  for (const row of rows) {
    for (const [key, value] of Object.entries(row)) {
      if (typeof value === "string") {
        const replacement = map[value]
        if (replacement !== undefined && replacement !== value) row[key] = replacement
      }
    }
  }
}

export type WriteReport = {
  counts: Record<string, number>
  inserted: Record<string, number>
}

export const writeWorld = async (
  target: SeedTarget,
  world: SeedWorld,
  log: (message: string) => void = () => {}
): Promise<WriteReport> => {
  log(`resetting ${world.slugs.join(", ")} on ${target.label}`)
  const inserted: Record<string, number> = {}

  try {
    await target.reset(world.slugs)

    const identityMap = await target.ensureAuthUsers(world.authUsers)
    const needsRemap = Object.entries(identityMap).some(([from, to]) => from !== to)

    await target.begin()
    for (const table of TABLE_ORDER) {
      let rows = world.rows[table]
      if (rows.length === 0) continue

      if (needsRemap) remapIds(rows, identityMap)

      const selfReference = SELF_REFERENCES[table]
      if (selfReference) rows = orderByDependency(rows, selfReference)

      await target.insert(table, rows)
      inserted[table] = rows.length
      log(`  ${table.padEnd(28)} ${rows.length}`)
    }
    await target.commit()
  } catch (error) {
    // A transactional target puts the old world back exactly as it was.
    await target.rollback?.()
    throw error
  }

  const counts: Record<string, number> = {}
  for (const table of TABLE_ORDER) {
    counts[table] = await target.count(table, world.orgIds)
  }

  return { counts, inserted }
}

/**
 * PostgREST and the SQL builder both need every row of a table to carry the
 * same columns; a key that appears on only some rows silently drops on the
 * others. Missing keys become null, which is why nothing may omit a column it
 * needs a database default for.
 */
export const normaliseRows = (rows: Row[]): { columns: string[]; rows: Row[] } => {
  const columns: string[] = []
  const seen = new Set<string>()

  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key)
        columns.push(key)
      }
    }
  }

  const filled = rows.map((row) => {
    if (Object.keys(row).length === columns.length) return row
    const complete: Row = {}
    for (const column of columns) complete[column] = row[column] ?? null
    return complete
  })

  return { columns, rows: filled }
}
