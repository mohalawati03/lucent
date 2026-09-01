import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { Client } from "pg"

import { ATOMIC_TABLES, type AuthUser, type Row, type TableName } from "./types"
import { normaliseRows, type SeedTarget } from "./writer"

/**
 * Delete the org over a direct Postgres connection with only the AUDIT triggers
 * disabled.
 *
 * A plain cascade delete cannot be used: deleting the org cascades through its
 * audited children (contracts, cheques, payments...), and each cascade-delete
 * fires the audit trigger, which inserts a fresh audit_log row referencing the
 * org the cascade is in the middle of removing, tripping the FK. The audit_log
 * rows that already exist cascade away fine (the FK is ON DELETE CASCADE); only
 * the NEW inserts fail.
 *
 * `session_replication_role = replica` is the wrong tool: it disables the FK
 * cascade triggers too, so children are orphaned instead of removed. Instead
 * disable exactly the triggers that call app.record_audit_row (found from the
 * catalogue, so a future audited table is covered automatically), leaving every
 * FK cascade and constraint trigger live, delete the org, then re-enable. Needs
 * the owner connection (DATABASE_URL, the session pooler), not PostgREST.
 */
const resetOverPg = async (databaseUrl: string, slugs: string[]): Promise<void> => {
  const client = new Client({
    connectionString: databaseUrl,
    ssl: { rejectUnauthorized: false },
  })
  await client.connect()
  try {
    const toggle = (verb: "disable" | "enable") => `
      do $$
      declare r record;
      begin
        for r in
          select c.relname as tbl, t.tgname
            from pg_trigger t
            join pg_class c on c.oid = t.tgrelid
            join pg_namespace n on n.oid = c.relnamespace
           where not t.tgisinternal
             and n.nspname = 'public'
             and t.tgfoid = 'app.record_audit_row'::regproc
        loop
          execute format('alter table public.%I ${verb} trigger %I', r.tbl, r.tgname);
        end loop;
      end $$;`
    await client.query(toggle("disable"))
    try {
      await client.query("delete from public.organizations where slug = any($1)", [slugs])
    } finally {
      await client.query(toggle("enable"))
    }
  } finally {
    await client.end()
  }
}

/** PostgREST gives every request its own transaction, so chunks stay modest. */
const CHUNK_SIZE = 500

export type SupabaseCredentials = { url: string; serviceRoleKey: string }

/**
 * Reads the service-role key from the environment and never from anywhere a
 * browser could reach. It bypasses RLS by design, which is the only way a seed
 * can write another organisation's rows — and the reason nothing here may ever
 * be imported by app code (§14 rule 9).
 */
export const readSupabaseCredentials = (
  env: NodeJS.ProcessEnv = process.env
): SupabaseCredentials | null => {
  const url = env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceRoleKey) return null
  return { url, serviceRoleKey }
}

export const createSupabaseTarget = (credentials: SupabaseCredentials): SeedTarget => {
  const client: SupabaseClient = createClient(
    credentials.url,
    credentials.serviceRoleKey,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )

  const insertChunk = async (table: TableName, rows: Row[]): Promise<void> => {
    const { error } = await client.from(table).insert(rows)
    if (error) {
      throw new Error(`insert into ${table} failed: ${error.message}`, { cause: error })
    }
  }

  return {
    label: `Supabase (${credentials.url})`,

    reset: async (slugs) => {
      // A first-ever seed (no audit history) deletes cleanly over PostgREST; a
      // re-seed of a live org carries audit rows and needs the trigger-suppressed
      // path, which requires the direct owner connection.
      const databaseUrl = process.env.DATABASE_URL
      if (databaseUrl) {
        await resetOverPg(databaseUrl, slugs)
        return
      }
      const { error } = await client.from("organizations").delete().in("slug", slugs)
      if (error) throw new Error(`reset failed: ${error.message}`, { cause: error })
    },

    ensureAuthUsers: async (users: AuthUser[]) => {
      const existing = new Map<string, string>()

      for (let page = 1; page <= 50; page += 1) {
        const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 })
        if (error) throw new Error(`listing auth users failed: ${error.message}`)
        for (const user of data.users) {
          if (user.email) existing.set(user.email.toLowerCase(), user.id)
        }
        if (data.users.length < 1000) break
      }

      const map: Record<string, string> = {}
      for (const user of users) {
        const found = existing.get(user.email.toLowerCase())
        if (found) {
          map[user.id] = found
          continue
        }
        // No password: portal users sign in by magic link and staff set their
        // own on first login. A seeded password would be a credential in a repo.
        const { data, error } = await client.auth.admin.createUser({
          email: user.email,
          email_confirm: true,
          user_metadata: { name: user.name, seeded: true },
        })
        if (error || !data.user) {
          throw new Error(`creating auth user ${user.email} failed: ${error?.message}`)
        }
        map[user.id] = data.user.id
      }

      return map
    },

    insert: async (table, rows) => {
      const { rows: filled } = normaliseRows(rows)

      if (ATOMIC_TABLES.includes(table)) {
        await insertChunk(table, filled)
        return
      }

      for (let start = 0; start < filled.length; start += CHUNK_SIZE) {
        await insertChunk(table, filled.slice(start, start + CHUNK_SIZE))
      }
    },

    count: async (table, orgIds) => {
      const column = table === "organizations" ? "id" : "org_id"
      const { count, error } = await client
        .from(table)
        .select("*", { count: "exact", head: true })
        .in(column, orgIds)
      if (error) throw new Error(`counting ${table} failed: ${error.message}`)
      return count ?? 0
    },

    begin: async () => {},
    commit: async () => {},
    close: async () => {},
  }
}
