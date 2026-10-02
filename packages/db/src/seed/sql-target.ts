import { normaliseRows, type SeedTarget } from "./writer"
import type { AuthUser, Row, TableName } from "./types"

/** Postgres refuses more than 65535 bind parameters in one statement. */
const MAX_PARAMS = 60_000
const MAX_ROWS_PER_STATEMENT = 1_000

/** The one thing both drivers share: PGlite's db.query and pg's client.query. */
export type SqlSession = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>
}

export const arrayLiteral = (values: unknown[]): string =>
  `{${values
    .map((value) => `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`)
    .join(",")}}`

/**
 * PGlite speaks the wire protocol, so arrays and json have to arrive as their
 * text representation; pg accepts the same text. Supabase takes the values as
 * JSON, which is why the world holds plain JavaScript values and each target
 * serialises its own way.
 */
const toParam = (value: unknown): unknown => {
  if (value === undefined) return null
  if (Array.isArray(value)) return arrayLiteral(value)
  if (value !== null && typeof value === "object") return JSON.stringify(value)
  return value
}

export type SqlTargetOptions = {
  label: string
  session: SqlSession
  ensureAuthUsers: (users: AuthUser[]) => Promise<Record<string, string>>
  close: () => Promise<void>
  /** Roll back instead of committing: the whole run, rehearsed and discarded. */
  dryRun?: boolean
}

/**
 * A target that writes a world in ONE transaction, from the reset to the last
 * row. Nothing is visible until it commits, so a demo started mid-refresh
 * copies the old world whole, and a refresh that fails leaves it untouched.
 *
 * The reset deletes the world's organisations under the switch the sandbox
 * sweeper uses (app.demo_cloning(), 0046): the audit trigger stands aside, so
 * the cascade through audited children cannot trip over the trail it would
 * otherwise write about an organisation it is removing, and no table needs its
 * triggers disabled (which would lock it for every office). The switch is
 * turned off again before a single row goes in, so contract and receipt
 * numbers, balances and unit counts are assigned exactly as on a first seed.
 *
 * A demo template's live sandboxes are registered in demo_sandboxes, which
 * cascades from the template. Those rows are set aside and put back once the
 * template is re-inserted under its same id, so a visitor mid-demo keeps their
 * copy and the sweeper still retires it on time.
 */
export const createSqlTarget = (options: SqlTargetOptions): SeedTarget => {
  const { session } = options
  let open = false
  let slugs: string[] = []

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

      await session.query(
        `insert into public.${table} (${columnList}) values ${tuples.join(", ")}`,
        params
      )
    }
  }

  const rollback = async (): Promise<void> => {
    if (!open) return
    open = false
    await session.query("rollback")
  }

  return {
    label: options.label,

    reset: async (worldSlugs) => {
      slugs = worldSlugs
      await session.query("begin")
      open = true
      await session.query("select set_config('lucent.demo_clone', 'on', true)")
      await session.query(
        `create temp table seed_kept_sandboxes on commit drop as
           select s.*
             from public.demo_sandboxes s
             join public.organizations o on o.id = s.template_org_id
            where o.slug = any($1)`,
        [arrayLiteral(slugs)]
      )
      await session.query("delete from public.organizations where slug = any($1)", [
        arrayLiteral(slugs),
      ])
      await session.query("select set_config('lucent.demo_clone', 'off', true)")
    },

    ensureAuthUsers: options.ensureAuthUsers,

    insert,

    count: async (table, orgIds) => {
      const column = table === "organizations" ? "id" : "org_id"
      const result = await session.query(
        `select count(*)::int as total from public.${table} where "${column}" = any($1)`,
        [arrayLiteral(orgIds)]
      )
      return Number(result.rows[0]?.total ?? 0)
    },

    // The transaction opened with the reset; the rows go into it.
    begin: async () => {},

    commit: async () => {
      // A sandbox whose template did not come back (a world that renamed its
      // organisation) is left to the cascade rather than failing the refresh.
      await session.query(
        `insert into public.demo_sandboxes
         select k.*
           from pg_temp.seed_kept_sandboxes k
          where exists (select 1 from public.organizations o where o.id = k.template_org_id)`
      )
      // The Overview reads cached aggregates; restate the world's own now
      // rather than leaving the fresh office behind yesterday's numbers until
      // the next 15-minute refresh.
      await session.query(
        `select public.refresh_dashboard_metrics(o.id)
           from public.organizations o
          where o.slug = any($1)`,
        [arrayLiteral(slugs)]
      )
      if (options.dryRun) {
        await rollback()
        return
      }
      open = false
      await session.query("commit")
    },

    rollback,

    close: async () => {
      await rollback().catch(() => {})
      await options.close()
    },
  }
}
