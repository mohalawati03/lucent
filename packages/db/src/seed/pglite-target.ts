import type { PGlite } from "@electric-sql/pglite"

import { createTestDb } from "../migrations"
import { createSqlTarget } from "./sql-target"
import type { SeedTarget } from "./writer"
import type { AuthUser } from "./types"

export type PgliteTarget = SeedTarget & { db: PGlite }

/**
 * An in-memory database with every migration applied. Pass `db` to write into
 * one that already exists — a test that seeds the same world twice.
 */
export const createPgliteTarget = async (existing?: PGlite): Promise<PgliteTarget> => {
  const db = existing ?? (await createTestDb())

  const target = createSqlTarget({
    label: "PGlite (in memory)",
    session: {
      query: async (sql, params) => {
        const result = await db.query<Record<string, unknown>>(sql, params)
        return { rows: result.rows }
      },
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

    close: async () => {
      if (!existing) await db.close()
    },
  })

  return { ...target, db }
}
