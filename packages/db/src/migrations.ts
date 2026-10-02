import { readdir, readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { PGlite } from "@electric-sql/pglite"

const HERE = dirname(fileURLToPath(import.meta.url))

/** Canonical migration directory, shared with the Supabase CLI. */
export const MIGRATIONS_DIR = join(HERE, "..", "..", "..", "supabase", "migrations")

export type Migration = { name: string; sql: string }

/** Every migration file, in lexical (= chronological) order. */
export async function readMigrations(): Promise<Migration[]> {
  const files = (await readdir(MIGRATIONS_DIR))
    .filter((f) => f.endsWith(".sql"))
    .sort()

  return Promise.all(
    files.map(async (name) => ({
      name,
      sql: await readFile(join(MIGRATIONS_DIR, name), "utf8"),
    }))
  )
}

/**
 * What Supabase provides before any of our migrations run: the auth schema,
 * the JWT-reading helpers our policies call, and the three PostgREST roles.
 * Recreating it here is what lets the isolation suite run on PGlite with no
 * Docker and no hosted project.
 */
const SUPABASE_BOOTSTRAP = `
  create schema if not exists auth;

  create table if not exists auth.users (
    id            uuid primary key default gen_random_uuid(),
    email         text unique,
    raw_user_meta_data jsonb not null default '{}'::jsonb,
    created_at    timestamptz not null default now()
  );

  -- The claims are set per transaction by asRole(); these read them exactly
  -- as the real helpers do — including the nullif: once a transaction has set
  -- the claims, the session keeps the setting as '' after it ends, and ''::json
  -- is an error, not an anonymous caller.
  create or replace function auth.uid() returns uuid
    language sql stable as $fn$
      select nullif(
        nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub', ''
      )::uuid
    $fn$;

  create or replace function auth.jwt() returns jsonb
    language sql stable as $fn$
      select coalesce(
        nullif(current_setting('request.jwt.claims', true), '')::jsonb,
        '{}'::jsonb
      )
    $fn$;

  create or replace function auth.role() returns text
    language sql stable as $fn$
      select coalesce(
        nullif(current_setting('request.jwt.claims', true), '')::json ->> 'role',
        current_setting('role', true)
      )
    $fn$;

  create or replace function auth.email() returns text
    language sql stable as $fn$
      select nullif(current_setting('request.jwt.claims', true), '')::json ->> 'email'
    $fn$;

  do $do$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then
      create role anon nologin noinherit;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then
      create role authenticated nologin noinherit;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then
      create role service_role nologin noinherit bypassrls;
    end if;
  end $do$;

  grant usage on schema public to anon, authenticated, service_role;
  grant usage on schema auth to anon, authenticated, service_role;
  grant select on auth.users to authenticated, service_role;
`

/** A fresh in-memory database with the bootstrap and every migration applied. */
export async function createTestDb(): Promise<PGlite> {
  const db = new PGlite()
  await db.exec(SUPABASE_BOOTSTRAP)

  for (const { name, sql } of await readMigrations()) {
    try {
      await db.exec(sql)
    } catch (cause) {
      throw new Error(`migration ${name} failed: ${(cause as Error).message}`, {
        cause,
      })
    }
  }
  return db
}

export type ActorRole = "anon" | "authenticated" | "service_role"

export type Actor = {
  role?: ActorRole
  /** auth.users.id — becomes auth.uid() inside the transaction. */
  userId?: string
  email?: string
  /** Extra JWT claims, merged last. */
  claims?: Record<string, unknown>
}

/**
 * Run queries as a real PostgREST role with real JWT claims, inside one
 * transaction, exactly as a request from that user would. Table owners and
 * superusers bypass RLS, so tests MUST go through here rather than querying
 * the connection directly — a test that forgets is testing nothing.
 */
export async function asRole<T>(
  db: PGlite,
  actor: Actor,
  run: (tx: {
    query: <R = Record<string, unknown>>(
      sql: string,
      params?: unknown[]
    ) => Promise<R[]>
  }) => Promise<T>
): Promise<T> {
  const role = actor.role ?? "authenticated"
  const claims = {
    role,
    ...(actor.userId ? { sub: actor.userId } : {}),
    ...(actor.email ? { email: actor.email } : {}),
    ...actor.claims,
  }

  await db.exec("begin")
  try {
    await db.exec(`set local role ${role}`)
    await db.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify(claims),
    ])

    const result = await run({
      query: async <R,>(sql: string, params: unknown[] = []) =>
        (await db.query<R>(sql, params)).rows,
    })

    await db.exec("commit")
    return result
  } catch (error) {
    await db.exec("rollback").catch(() => {})
    throw error
  }
}

/** Assert a statement is rejected (RLS denial, constraint, or permission). */
export async function expectDenied(
  db: PGlite,
  actor: Actor,
  sql: string,
  params: unknown[] = []
): Promise<string> {
  try {
    await asRole(db, actor, (tx) => tx.query(sql, params))
  } catch (error) {
    return (error as Error).message
  }
  throw new Error(`expected the statement to be denied, but it succeeded: ${sql}`)
}
