import { Client } from "pg"

import { arrayLiteral, createSqlTarget } from "./sql-target"
import type { SeedTarget } from "./writer"
import type { AuthUser } from "./types"

/**
 * The demo refresh: the whole world written over one direct connection
 * (DATABASE_URL, the session pooler) in one transaction — see sql-target.ts for
 * why that matters to a visitor starting a demo at the same moment.
 *
 * The connection's role owns the tables and bypasses RLS, as the migrations
 * do; that is the reason this target, like every seed, may never be imported
 * by app code (§14 rule 9).
 *
 * Identities are looked up, not created: the demo's staff and portal accounts
 * were minted by the first seed (`--target=supabase`, through the auth admin
 * API, which is the only correct way to create one) and are found again by
 * email. A world that needs an account nobody has created yet stops here
 * rather than writing half a demo.
 */
export const createPostgresTarget = async (
  databaseUrl: string,
  options: { dryRun?: boolean } = {}
): Promise<SeedTarget> => {
  const client = new Client({
    connectionString: databaseUrl,
    ssl: { rejectUnauthorized: false },
  })
  await client.connect()

  return createSqlTarget({
    label: `Postgres (${new URL(databaseUrl).hostname})${options.dryRun ? " — dry run" : ""}`,
    session: {
      query: async (sql, params) => {
        const result = await client.query(sql, params)
        return { rows: result.rows }
      },
    },
    dryRun: options.dryRun,

    ensureAuthUsers: async (users: AuthUser[]) => {
      const emails = users.map((user) => user.email.toLowerCase())
      const { rows } = await client.query<{ id: string; email: string }>(
        "select id, lower(email) as email from auth.users where lower(email) = any($1)",
        [arrayLiteral(emails)]
      )
      const byEmail = new Map(rows.map((row) => [row.email, row.id]))
      const missing = emails.filter((email) => !byEmail.has(email))
      if (missing.length > 0) {
        throw new Error(
          `these accounts do not exist yet: ${missing.join(", ")} — run the seed once with --target=supabase to create them`
        )
      }
      return Object.fromEntries(
        users.map((user) => [user.id, byEmail.get(user.email.toLowerCase()) as string])
      )
    },

    close: async () => {
      await client.end()
    },
  })
}
