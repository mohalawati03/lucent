import type { PGlite } from "@electric-sql/pglite"

import { createTestDb } from "../migrations"
import { normaliseRows, type SeedTarget } from "./writer"
import type { AuthUser, Row, TableName } from "./types"

/** Postgres refuses more than 65535 bind parameters in one statement. */
const MAX_PARAMS = 60_000
const MAX_ROWS_PER_STATEMENT = 1_000

export type PgliteTarget = SeedTarget & { db: PGlite }

const arrayLiteral = (values: unknown[]): string =>
  `{${values
    .map((value) => `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`)
    .join(",")}}`

/**
 * PGlite speaks the wire protocol, so arrays and json have to arrive as their
 * text representation. Supabase takes the same values as JSON, which is why the
 * world holds plain JavaScript values and each target serialises its own way.
 */
const toParam = (value: unknown): unknown => {
  if (value === undefined) return null
  if (Array.isArray(value)) return arrayLiteral(value)
  if (value !== null && typeof value === "object") return JSON.stringify(value)
  return value
}

export const createPgliteTarget = async (): Promise<PgliteTarget> => {
  const db = await createTestDb()

  const insert = async (table: TableName, rows: Row[]): Promise<void> => {
    const { columns, rows: filled } = normaliseRows(rows)
    const chunkSize = Math.max(
      1,
      Math.min(MAX_ROWS_PER_STATEMENT, Math.floor(MAX_PARAMS / columns.length))
    )
    const columnList = columns.map((column) => `"${column}"`).join(", ")

    for (let start = 0; start < filled.length; start += chunkSize) {
      const chunk = filled.slice(start, start + chunkSize)
      const params: unknown[] = []
      const tuples = chunk.map((row) => {
        const placeholders = columns.map((column) => {
          params.push(toParam(row[column]))
          return `$${params.length}`
        })
        return `(${placeholders.join(", ")})`
      })

      await db.query(
        `insert into public.${table} (${columnList}) values ${tuples.join(", ")}`,
        params
      )
    }
  }

  return {
    label: "PGlite (in memory)",
    db,

    reset: async (slugs) => {
      await db.query("delete from public.organizations where slug = any($1)", [
        arrayLiteral(slugs),
      ])
    },

    ensureAuthUsers: async (users: AuthUser[]) => {
      for (const user of users) {
        await db.query(
          `insert into auth.users (id, email, raw_user_meta_data)
           values ($1, $2, $3)
           on conflict do nothing`,
          [user.id, user.email, JSON.stringify({ name: user.name })]
        )
      }
      // The ids the world invented are the ids in the database, so the map is
      // the identity and writeWorld skips the remap pass entirely.
      return Object.fromEntries(users.map((user) => [user.id, user.id]))
    },

    insert,

    count: async (table, orgIds) => {
      const column = table === "organizations" ? "id" : "org_id"
      const result = await db.query<{ total: number }>(
        `select count(*)::int as total from public.${table} where "${column}" = any($1)`,
        [arrayLiteral(orgIds)]
      )
      return result.rows[0]?.total ?? 0
    },

    begin: async () => {
      await db.exec("begin")
    },

    commit: async () => {
      await db.exec("commit")
    },

    close: async () => {
      await db.close()
    },
  }
}
