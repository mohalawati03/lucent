import { readFileSync } from "node:fs"
import { join } from "node:path"

import { createClient } from "@supabase/supabase-js"

import { MIGRATIONS_DIR } from "./migrations"

/**
 * Seats the founder's platform-admin account: creates (or finds) the auth user
 * and puts it on the public.platform_admins roster. Runs AFTER migrate.ts —
 * the package script `setup:founder` chains the two, so the whole first-time
 * setup is one command from the repo root:
 *
 *   pnpm --dir packages/db setup:founder
 *
 * Credentials come from FOUNDER-ADMIN-SETUP.local.txt at the repo root (git-
 * ignored; ADMIN_EMAIL= and ADMIN_PASSWORD= lines). Nothing sensitive lives in
 * this file or ever prints: the script echoes the email's shape and the word
 * "ok", never the password. Idempotent — an existing user is re-used and the
 * roster row is upserted, so re-running after a partial failure is safe.
 *
 * Two-factor enrollment cannot be scripted and should not be: the TOTP secret
 * belongs on the founder's phone alone. First login at admin.<root>/login
 * walks through it.
 */

const readKv = (path: string): Record<string, string> => {
  try {
    return Object.fromEntries(
      readFileSync(path, "utf8")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("#"))
        .map((line) => {
          const eq = line.indexOf("=")
          return eq === -1
            ? ["", ""]
            : [line.slice(0, eq).trim(), line.slice(eq + 1).trim().replace(/^["']|["']$/g, "")]
        })
        .filter(([key, value]) => key && value)
    )
  } catch {
    return {}
  }
}

const main = async (): Promise<void> => {
  const repoRoot = join(MIGRATIONS_DIR, "..", "..")
  const env = readKv(join(repoRoot, "apps", "app", ".env.local"))
  const creds = readKv(join(repoRoot, "FOUNDER-ADMIN-SETUP.local.txt"))

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY
  const email = (process.env.ADMIN_EMAIL ?? creds.ADMIN_EMAIL ?? "").toLowerCase()
  const password = process.env.ADMIN_PASSWORD ?? creds.ADMIN_PASSWORD

  if (!url || !serviceKey) {
    console.error("Missing Supabase url/service key — check apps/app/.env.local.")
    process.exitCode = 1
    return
  }
  if (!email || !password) {
    console.error(
      "Missing ADMIN_EMAIL / ADMIN_PASSWORD lines in FOUNDER-ADMIN-SETUP.local.txt at the repo root."
    )
    process.exitCode = 1
    return
  }
  if (password.length < 16) {
    console.error("ADMIN_PASSWORD is under 16 characters — pick a longer one.")
    process.exitCode = 1
    return
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })

  // Create the auth user; if the address already has one, find and reuse it so
  // a re-run (or a dashboard-created account) converges instead of failing.
  let userId: string | null = null
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  if (created.data.user) {
    userId = created.data.user.id
    console.log(`auth user created for ${email.replace(/^(..).*(@.*)$/, "$1***$2")}`)
  } else {
    const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
    if (error) {
      console.error(`could not create or look up the user: ${created.error?.message}`)
      process.exitCode = 1
      return
    }
    const existing = data.users.find((u) => (u.email ?? "").toLowerCase() === email)
    if (!existing) {
      console.error(`create failed (${created.error?.message}) and no existing user matches.`)
      process.exitCode = 1
      return
    }
    userId = existing.id
    console.log("auth user already existed — reusing it (password unchanged)")
  }

  // The roster row. platform_admins has no client-side write path by design;
  // the service key is the out-of-band act 0026 describes.
  const { error: rosterError } = await admin
    .from("platform_admins")
    .upsert({ user_id: userId, is_active: true }, { onConflict: "user_id" })
  if (rosterError) {
    console.error(`roster upsert failed: ${rosterError.message}`)
    process.exitCode = 1
    return
  }
  console.log("platform_admins roster: ok (is_active = true)")

  console.log(
    "\ndone. Sign in at https://admin.lucentsuite.com/login (dev: http://admin.lvh.me:3001/login)\n" +
      "First login walks you through two-factor setup — have your authenticator app ready,\n" +
      "and save the recovery codes it shows you exactly once."
  )
}

main().catch((error: unknown) => {
  console.error((error as Error).message)
  process.exitCode = 1
})
