import { readFileSync } from "node:fs"
import { join } from "node:path"

import { Client } from "pg"

import { MIGRATIONS_DIR, readMigrations } from "./migrations"

/**
 * Applies supabase/migrations to a real project over a direct Postgres
 * connection.
 *
 * The dashboard SQL editor is not a viable path here: 0006_rls.sql alone is over
 * 200 KB and the editor truncates. The Supabase CLI would work but wants a login
 * and a linked project; this needs one connection string and nothing else, which
 * also makes it the deploy path for every migration after these seven.
 *
 * Usage:
 *   DATABASE_URL="postgresql://postgres:<password>@<host>:5432/postgres" \
 *     npx tsx src/migrate.ts
 *
 * Take the string from Supabase: Settings -> Database -> Connection string ->
 * URI. Use the direct connection (port 5432) rather than the pooler: migrations
 * create types and functions, and the transaction pooler cannot carry those.
 */

const readEnvFile = (path: string): Record<string, string> => {
  try {
    return Object.fromEntries(
      readFileSync(path, "utf8")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("#"))
        .map((line) => {
          const eq = line.indexOf("=")
          return [line.slice(0, eq).trim(), line.slice(eq + 1).trim().replace(/^["']|["']$/g, "")]
        })
        .filter(([key, value]) => key && value)
    )
  } catch {
    return {}
  }
}

const main = async (): Promise<void> => {
  const fromFile = readEnvFile(
    join(MIGRATIONS_DIR, "..", "..", "apps", "app", ".env.local")
  )
  const connectionString = process.env.DATABASE_URL ?? fromFile.DATABASE_URL

  if (!connectionString) {
    console.error(
      [
        "DATABASE_URL is not set.",
        "",
        "Supabase dashboard -> Settings -> Database -> Connection string -> URI,",
        "then either export it or add a DATABASE_URL line to apps/app/.env.local.",
        "Use the direct connection on port 5432, not the pooler: these migrations",
        "create types and functions and the transaction pooler cannot carry them.",
      ].join("\n")
    )
    process.exitCode = 1
    return
  }

  // Optional name filters: `tsx src/migrate.ts 0043` (or `0042 0043`) applies
  // only the migrations whose filename contains one of the given strings. This
  // is the safe path once the schema is already live: re-running the WHOLE
  // chain re-executes early files, and a `create or replace view` in an early
  // migration cannot rebuild a view that a LATER migration has since widened
  // ("cannot drop columns from view"). Applying just the new file sidesteps
  // that entirely. With no argument the full chain runs, as before.
  const filters = process.argv.slice(2)
  const all = await readMigrations()
  const migrations = filters.length
    ? all.filter((m) => filters.some((f) => m.name.includes(f)))
    : all

  if (filters.length && migrations.length === 0) {
    console.error(`no migration matched ${filters.join(", ")}`)
    process.exitCode = 1
    return
  }

  const client = new Client({
    connectionString,
    // Supabase terminates TLS with a certificate this client has no root for.
    // The connection is still encrypted; only the chain is unverified.
    ssl: { rejectUnauthorized: false },
    statement_timeout: 120_000,
  })

  await client.connect()
  console.log(
    filters.length
      ? `connected, applying ${migrations.length} of ${all.length} migrations matching ${filters.join(", ")}`
      : `connected, applying ${migrations.length} migrations`
  )

  try {
    for (const { name, sql } of migrations) {
      const started = process.hrtime.bigint()
      try {
        // Each file is its own transaction: 0003 to 0007 are idempotent, so a
        // failure rolls that file back and leaves the earlier ones in place.
        await client.query("begin")
        await client.query(sql)
        await client.query("commit")
      } catch (error) {
        await client.query("rollback").catch(() => {})
        const message = (error as Error).message
        // 0001 and 0002 are the marketing lead form and are NOT re-runnable.
        // A second run trips "already exists", which is not a failure here.
        if (/already exists/i.test(message) && /000[12]_/.test(name)) {
          console.log(`  ${name.padEnd(28)} skipped, already applied`)
          continue
        }
        throw new Error(`${name} failed: ${message}`, { cause: error })
      }
      const ms = Number(process.hrtime.bigint() - started) / 1e6
      console.log(`  ${name.padEnd(28)} ok  ${ms.toFixed(0)}ms`)
    }

    const { rows } = await client.query<{ tables: string; policies: string }>(
      `select
         (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r')::text as tables,
         (select count(*) from pg_policy)::text as policies`
    )
    console.log(`\ndone. ${rows[0].tables} tables, ${rows[0].policies} policies.`)
  } finally {
    await client.end()
  }
}

main().catch((error: unknown) => {
  console.error((error as Error).message)
  process.exitCode = 1
})
