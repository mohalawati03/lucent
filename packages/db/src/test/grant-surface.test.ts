import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { CUSTOMER_TABLES, createWorld, type World } from "./world"

/**
 * RLS is the second lock, not the first. A role holding no grant on a table
 * never reaches its policies at all — and every suite before this one tested
 * policies, which is exactly where a grant-level hole hides: the policy is
 * correct, and the client never has to satisfy it.
 *
 * This suite reads the catalogue rather than the data, so a grant that gets
 * widened by accident is caught even when no policy would have let the row
 * through anyway.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const manager = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })

type PrivRow = { relname: string; priv: string }

const privileges = async (role: string) =>
  asRole(world.db, { role: "service_role" }, (tx) =>
    tx.query<PrivRow>(
      `select c.relname, p.priv
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         cross join lateral unnest(array['select', 'insert', 'update', 'delete']) as p(priv)
        where n.nspname = 'public'
          and c.relkind in ('r', 'p', 'v', 'm')
          and has_table_privilege($1, c.oid, p.priv)
        order by c.relname, p.priv`,
      [role]
    )
  )

describe("anon", () => {
  it("holds no privilege on anything but the marketing lead form", async () => {
    const rows = await privileges("anon")
    expect(rows.map((r) => `${r.relname}.${r.priv}`)).toEqual(["leads.insert"])
  })

  it("reads nothing back from any customer table", async () => {
    for (const table of CUSTOMER_TABLES) {
      const message = await expectDenied(
        world.db,
        { role: "anon" },
        `select * from public.${table}`
      )
      expect(message, `anon reached ${table}`).toMatch(/permission denied/i)
    }
  })
})

describe("authenticated", () => {
  it("holds select and nothing else on the audit log", async () => {
    const rows = (await privileges("authenticated"))
      .filter((r) => r.relname === "audit_log")
      .map((r) => r.priv)
    expect(rows).toEqual(["select"])
  })

  it("holds no write on the tables only Lucent writes", async () => {
    const readOnlyToClients: Record<string, string[]> = {
      payment_webhook_events: ["select"],
      owners_sensitive: ["select"],
      tenants_sensitive: ["select"],
    }

    for (const [relname, expected] of Object.entries(readOnlyToClients)) {
      const rows = (await privileges("authenticated"))
        .filter((r) => r.relname === relname)
        .map((r) => r.priv)
      expect(rows, `${relname} was writable by a client token`).toEqual(expected)
    }
  })

  it("cannot burn a number out of Lucent's own invoice sequence", async () => {
    const message = await expectDenied(
      world.db,
      manager(),
      "select nextval('public.subscription_invoice_number_seq')"
    )
    expect(message).toMatch(/permission denied/i)

    const anonymous = await expectDenied(
      world.db,
      { role: "anon" },
      "select nextval('public.subscription_invoice_number_seq')"
    )
    expect(anonymous).toMatch(/permission denied/i)
  })
})

describe("the schema itself", () => {
  /**
   * A materialised view ignores row level security entirely — there is no such
   * thing as a policy on one — so §13's dashboard aggregate must be unreadable
   * by every client role and served through a view or a definer function that
   * re-applies the org scope. 0006 fails the migration over this; the assertion
   * is repeated here so it is visible when someone adds one.
   */
  it("exposes no materialised view to a client role", async () => {
    const rows = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ relname: string }>(
        `select c.relname
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public'
            and c.relkind = 'm'
            and (has_table_privilege('anon', c.oid, 'select')
                 or has_table_privilege('authenticated', c.oid, 'select'))`
      )
    )
    expect(rows).toEqual([])
  })

  it("forces row level security on every table and gives each one a policy", async () => {
    const rows = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ relname: string }>(
        `select c.relname
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public'
            and c.relkind in ('r', 'p')
            and (not (c.relrowsecurity and c.relforcerowsecurity)
                 or not exists (select 1 from pg_policy p where p.polrelid = c.oid))`
      )
    )
    expect(rows).toEqual([])
  })

  /**
   * `create function` grants EXECUTE to PUBLIC, and PUBLIC includes anon.
   *
   * This test used to exempt trigger functions from the enumeration, on the
   * reasoning that "a trigger function cannot be invoked directly — Postgres
   * refuses before the body runs — so they are reachable by nobody". R5-2
   * disproved it. EXECUTE on a trigger function is what CREATE TRIGGER checks,
   * and any role may create a TEMP table and attach a trigger to it: a tenant
   * portal token attached three definer trigger functions to a temp table and
   * performed cross-org writes and forged audit rows through them. So the
   * enumeration covers EVERY function of every return type, with no exemption.
   *
   * The second half is the assertion that encoded the disproved reasoning. It
   * matched /trigger/i, because the refusal it expected was "trigger functions
   * can only be called as triggers" — the message you get AFTER passing the
   * privilege check. The refusal now comes one step earlier, at the privilege,
   * which is the difference the fix made.
   */
  /**
   * The one deliberate exception, argued in 0041's header: the checkout form's
   * live slug check is the schema's FIRST anon-executable SECURITY DEFINER
   * function, and that is a named decision rather than drift. It answers one
   * yes/no question about namespace availability (plus which rule refused) and
   * returns no row data, no counts, nothing an org owns — the same class of
   * fact a browser learns anyway by trying https://{slug}.lucentsuite.com. The
   * 0041 revoke strips PUBLIC before granting anon by name, so the second half
   * of the query (PUBLIC execute) still admits nothing.
   */
  const ANON_CALLABLE = ["subdomain_is_available -> jsonb"]

  it("leaves anon no callable function in the public schema, trigger functions included", async () => {
    const rows = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ proname: string; rettype: string }>(
        `select p.proname, pg_get_function_result(p.oid) as rettype
           from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public'
            and (has_function_privilege('anon', p.oid, 'execute')
                 or has_function_privilege('public', p.oid, 'execute'))
          order by p.proname`
      )
    )
    expect(rows.map((r) => `${r.proname} -> ${r.rettype}`)).toEqual(ANON_CALLABLE)

    const message = await expectDenied(
      world.db,
      { role: "anon" },
      "select public.sync_contract_balance()"
    )
    expect(message).toMatch(/permission denied for function/i)
  })

  it("leaves PUBLIC no execute right on the helper schema", async () => {
    const rows = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ proname: string }>(
        `select p.proname
           from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'app'
            and has_function_privilege('public', p.oid, 'execute')`
      )
    )
    expect(rows).toEqual([])
  })
})
