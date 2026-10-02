import { writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { createPgliteTarget } from "./pglite-target"
import { createPostgresTarget } from "./postgres-target"
import { createSupabaseTarget, readSupabaseCredentials } from "./supabase-target"
import { buildStressWorld } from "./stress"
import { TABLE_ORDER, type SeedWorld } from "./types"
import { buildDemoWorld, DEFAULT_SEED } from "./world"
import { writeWorld, type SeedTarget } from "./writer"

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, "..", "..", "..", "..")

type Flags = {
  target: "pglite" | "supabase" | "postgres" | "auto"
  dryRun: boolean
  seed: string
  today?: string
  stress: boolean
  onlyStress: boolean
  stressUnits?: number
  stressContracts?: number
  stressCheques?: number
  dump?: string
}

const parseFlags = (argv: string[]): Flags => {
  const flags: Flags = {
    target: "auto",
    dryRun: false,
    seed: DEFAULT_SEED,
    stress: false,
    onlyStress: false,
  }

  for (const arg of argv) {
    const [name, value] = arg.startsWith("--") ? arg.slice(2).split("=", 2) : ["", ""]
    switch (name) {
      case "stress":
        flags.stress = true
        break
      case "only-stress":
        flags.stress = true
        flags.onlyStress = true
        break
      case "target":
        if (value !== "pglite" && value !== "supabase" && value !== "postgres") {
          throw new Error("--target must be pglite, supabase or postgres")
        }
        flags.target = value
        break
      case "dry-run":
        flags.dryRun = true
        break
      case "seed":
        flags.seed = value
        break
      case "today":
        flags.today = value
        break
      case "stress-units":
        flags.stressUnits = Number(value)
        break
      case "stress-contracts":
        flags.stressContracts = Number(value)
        break
      case "stress-cheques":
        flags.stressCheques = Number(value)
        break
      case "dump":
        flags.dump = value
        break
      case "help":
        printHelp()
        process.exit(0)
        break
      default:
        throw new Error(`unknown argument ${arg}`)
    }
  }

  return flags
}

const printHelp = (): void => {
  process.stdout.write(
    [
      "pnpm seed [options]",
      "",
      "  --target=pglite|supabase|postgres",
      "                            where to write (default: supabase when its env vars are set);",
      "                            postgres writes over DATABASE_URL in one transaction — the",
      "                            nightly demo refresh, which never shows a half-written world",
      "  --dry-run                 with --target=postgres: do everything, then roll it all back",
      "  --seed=<string>           PRNG seed, changes the whole world (default: " + DEFAULT_SEED + ")",
      "  --today=YYYY-MM-DD        anchor date; pin it to freeze a world byte for byte",
      "  --stress                  also seed the 5,000-unit stress organisation (§13)",
      "  --only-stress             seed the stress organisation and nothing else",
      "  --stress-units=N          override the stress unit count",
      "  --stress-contracts=N      override the stress contract count",
      "  --stress-cheques=N        override the stress cheque count",
      "  --dump=<file>             write the PGlite database to a file for offline demos",
      "",
    ].join("\n")
  )
}

const loadEnvFiles = async (): Promise<void> => {
  try {
    const dotenv = await import("dotenv")
    dotenv.config({ path: join(REPO_ROOT, ".env"), quiet: true })
    dotenv.config({ path: join(REPO_ROOT, "apps", "app", ".env.local"), quiet: true })
  } catch {
    // dotenv is a dev dependency; running without it just means the process
    // environment is used as-is.
  }
}

const printCounts = (world: SeedWorld, counts: Record<string, number>): void => {
  const width = Math.max(...TABLE_ORDER.map((table) => table.length))
  process.stdout.write(`\n${world.label} — rows in the database\n`)
  let total = 0
  for (const table of TABLE_ORDER) {
    const count = counts[table] ?? 0
    total += count
    process.stdout.write(`  ${table.padEnd(width)}  ${String(count).padStart(7)}\n`)
  }
  process.stdout.write(`  ${"total".padEnd(width)}  ${String(total).padStart(7)}\n`)
}

const main = async (): Promise<void> => {
  const flags = parseFlags(process.argv.slice(2))
  await loadEnvFiles()

  const credentials = readSupabaseCredentials()
  const usePostgres = flags.target === "postgres"
  const useSupabase =
    flags.target === "supabase" || (flags.target === "auto" && credentials !== null)

  if (useSupabase && !credentials) {
    throw new Error(
      "--target=supabase needs SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY"
    )
  }
  if (usePostgres && !process.env.DATABASE_URL) {
    throw new Error("--target=postgres needs DATABASE_URL (the session pooler connection string)")
  }
  if (flags.dryRun && !usePostgres) {
    throw new Error("--dry-run applies to --target=postgres, the one transactional remote target")
  }

  const worlds: SeedWorld[] = []
  if (!flags.onlyStress) {
    worlds.push(buildDemoWorld({ seed: flags.seed, today: flags.today }))
  }
  if (flags.stress) {
    worlds.push(
      buildStressWorld({
        seed: flags.seed,
        today: flags.today,
        units: flags.stressUnits,
        contracts: flags.stressContracts,
        cheques: flags.stressCheques,
      })
    )
  }

  const target: SeedTarget = usePostgres
    ? await createPostgresTarget(process.env.DATABASE_URL as string, { dryRun: flags.dryRun })
    : useSupabase
      ? createSupabaseTarget(credentials as NonNullable<typeof credentials>)
      : await createPgliteTarget()

  const startedAt = Date.now()
  process.stdout.write(`seeding ${target.label}\n`)

  try {
    for (const world of worlds) {
      const { counts } = await writeWorld(target, world, (message) =>
        process.stdout.write(`${message}\n`)
      )
      printCounts(world, counts)
    }

    if (flags.dump) {
      const db = (target as { db?: { dumpDataDir?: () => Promise<Blob> } }).db
      if (!db?.dumpDataDir) {
        throw new Error("--dump only works against the PGlite target")
      }
      const dump = await db.dumpDataDir()
      await writeFile(flags.dump, Buffer.from(await dump.arrayBuffer()))
      process.stdout.write(`\nwrote ${flags.dump}\n`)
    }
  } finally {
    await target.close()
  }

  process.stdout.write(`\ndone in ${((Date.now() - startedAt) / 1000).toFixed(1)}s\n`)
}

main().catch((error: unknown) => {
  process.stderr.write(`${(error as Error).stack ?? String(error)}\n`)
  process.exitCode = 1
})
