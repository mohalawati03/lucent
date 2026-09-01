import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { Client } from "pg"

import { MIGRATIONS_DIR } from "./migrations"

/**
 * Dumps every row of every table in the public schema to JSONL files — one
 * file per table, one JSON object per line — plus a manifest of row counts
 * and sequence positions. The safety net taken before any large refactor:
 * schema is reproducible from supabase/migrations (idempotent by rule), so
 * data is the only thing that needs a copy.
 *
 * Deliberately NOT dumped: the auth schema (Supabase-managed; contains
 * password hashes that do not belong in a synced folder) and storage file
 * bytes (unreachable over SQL — storage.objects metadata alone would not
 * restore a bucket).
 *
 * Usage, from packages/db:
 *   npx tsx src/dump.ts [output-dir]
 *
 * DATABASE_URL is taken from the environment or apps/app/.env.local, the
 * same way src/migrate.ts finds it. Default output directory is
 * <repo>/backups/<UTC timestamp>/.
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
  const repoRoot = join(MIGRATIONS_DIR, "..", "..")
  const fromFile = readEnvFile(join(repoRoot, "apps", "app", ".env.local"))
  const connectionString = process.env.DATABASE_URL ?? fromFile.DATABASE_URL

  if (!connectionString) {
    console.error("DATABASE_URL is not set (env or apps/app/.env.local).")
    process.exitCode = 1
    return
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19) + "Z"
  const outDir = process.argv[2] ?? join(repoRoot, "backups", stamp)
  mkdirSync(outDir, { recursive: true })

  const client = new Client({
    connectionString,
    ssl: { rejectUnauthorized: false },
    statement_timeout: 120_000,
  })

  await client.connect()

  try {
    const { rows: tables } = await client.query<{ name: string }>(
      `select c.relname as name
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
        order by c.relname`
    )
    console.log(`connected, dumping ${tables.length} public tables to ${outDir}`)

    const counts: Record<string, number> = {}
    for (const { name } of tables) {
      // Identifier comes from pg_class, not user input, but quote it anyway.
      const { rows } = await client.query(`select * from public."${name}"`)
      writeFileSync(
        join(outDir, `${name}.jsonl`),
        rows.map((row) => JSON.stringify(row)).join("\n") + (rows.length ? "\n" : ""),
        "utf8"
      )
      counts[name] = rows.length
      console.log(`  ${name.padEnd(36)} ${String(rows.length).padStart(6)} rows`)
    }

    const { rows: sequences } = await client.query<{
      name: string
      last_value: string | null
    }>(
      `select sequencename as name, last_value::text as last_value
         from pg_sequences where schemaname = 'public' order by sequencename`
    )

    const total = Object.values(counts).reduce((a, b) => a + b, 0)
    writeFileSync(
      join(outDir, "manifest.json"),
      JSON.stringify(
        {
          dumped_at: new Date().toISOString(),
          tables: counts,
          total_rows: total,
          sequences: Object.fromEntries(sequences.map((s) => [s.name, s.last_value])),
          note: "public schema data only; schema DDL reproducible from supabase/migrations; auth schema and storage bytes not included",
        },
        null,
        2
      ),
      "utf8"
    )
    console.log(`\ndone. ${tables.length} tables, ${total} rows total. manifest.json written.`)
  } finally {
    await client.end()
  }
}

main().catch((error: unknown) => {
  console.error((error as Error).message)
  process.exitCode = 1
})
