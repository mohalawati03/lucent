import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { createTestDb } from "../migrations"

import type { PGlite } from "@electric-sql/pglite"

/**
 * The half of this work that is worth more than the twelve regressions beside
 * it.
 *
 * Four rounds of auditing found the SAME defect in six different places, and
 * every round fixed the six and left the shape. Build steps 2 to 14 add tables
 * to this schema — a second product, a payments ledger, a partitioned cheque
 * table — and the natural way to add one is to copy the shortest grant line
 * above it. Nobody adding that table will be reading the conversation that
 * produced the six.
 *
 * So every assertion below is DATA-DRIVEN off the catalogue. None of them names
 * a table it expects to find; they enumerate what is actually there and fail on
 * anything that breaks the rule. A table added in step 2 is covered the moment
 * it is created, and the failure names it.
 *
 * Where a rule genuinely has exceptions, the exception is a documented entry
 * with a stated reason AND a second assertion that the reason is true — an
 * allowlist nobody checks is a hole with a comment on it. Two examples: the
 * only columns exempt from the attribution rule are the two whose stamp trigger
 * this file then goes and finds in pg_trigger, and the only views exempt from
 * the soft-delete rule are the two whose own gate is strictly narrower than the
 * base policy's.
 */

let db: PGlite

beforeAll(async () => {
  db = await createTestDb()
}, 120_000)

afterAll(async () => {
  await db.close()
})

/**
 * Catalogue reads run as the connection's own role rather than through
 * asRole(), and that is not the usual "a test that forgets is testing nothing"
 * mistake — it is required here. The information_schema views filter themselves
 * to rows where the current user is the grantor or the grantee, so
 * column_privileges queried under service_role returns ZERO rows for grants
 * made BY the owner TO authenticated. A test built on that empty result passes
 * for the same reason an unplugged smoke alarm never goes off, which is why the
 * surface check below counts what it found before anything asserts on it.
 *
 * Nothing here reads customer data, so there is no row security to bypass.
 */
const query = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  db.query<R>(sql, params).then((r) => r.rows)

const CLIENT_ROLES = ["anon", "authenticated"] as const

/**
 * The marketing funnel predates every organisation: an anonymous visitor
 * inserts one row and can read nothing back. That is the lead form (0001) and
 * the checkout request (0038) — the latter's anon INSERT is column-named, so
 * grant-surface.test.ts still pins anon's whole TABLE-level surface to exactly
 * `leads.insert`. Both are excluded here rather than re-argued.
 */
const ANON_FUNNEL = ["leads", "checkout_requests"]

// ═══════════════════════════════════════════════════════════════════════════
// 1. No customer table carries a table-wide INSERT or UPDATE grant to a client
// ═══════════════════════════════════════════════════════════════════════════

describe("the table-wide write grant", () => {
  /**
   * Postgres checks grants BEFORE policies. A table-wide
   * `grant insert, update on X to authenticated` makes every column of X
   * writable from a browser token whatever the policy on X says, and the policy
   * never runs to find out. That is R4-2, R4-4, R4-6, R4-10 and half of R4-12,
   * all five of them.
   *
   * 0006 fails the migration over this. The check is repeated here as a TEST
   * because a migration self-check only runs when somebody runs the migration,
   * and because the failure message wants to be visible in the place people
   * look when they are adding a table.
   */
  it("exists on no table in public, for either client role", async () => {
    const rows = await query<{ relname: string; grantee: string; priv: string }>(
      `select c.relname, g.grantee, p.priv
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         cross join lateral unnest(array['anon', 'authenticated']) as g(grantee)
         cross join lateral unnest(array['insert', 'update']) as p(priv)
        where n.nspname = 'public'
          and c.relkind in ('r', 'p')
          and c.relname <> all ($1::text[])
          and has_table_privilege(g.grantee, c.oid, p.priv)
        order by c.relname, g.grantee, p.priv`,
      [ANON_FUNNEL]
    )
    expect(
      rows.map((r) => `${r.relname}: ${r.priv} to ${r.grantee}`),
      "a table-wide write grant, which no policy can narrow"
    ).toEqual([])
  })

  /**
   * has_table_privilege() and information_schema disagree about exactly the
   * thing this rule is about, and that disagreement is the point.
   * has_table_privilege() answers for the TABLE-level privilege only;
   * information_schema.column_privileges reports a row per column whether the
   * privilege was granted column-by-column or inherited from the table. So
   * comparing them is how "granted on the table" is told apart from "granted on
   * these named columns", which is the whole distinction.
   *
   * If the two ever agree that a table is fully covered, the grant is either
   * table-wide or names literally every column, and both mean nobody chose.
   *
   * UPDATE only, and the restriction is the rule rather than a concession.
   * Every table in this schema withholds at least id and org_id from UPDATE —
   * a row is not moved between organisations and its identity is not rewritten
   * — so a fully covered UPDATE list can only mean somebody granted everything.
   * INSERT is a different question: at insert there is no existing row to move,
   * and on a table that denormalises nothing and attributes nothing
   * (building_owners, notifications) the whole row genuinely IS the client's to
   * author. What must be withheld at insert is withheld by category, and the
   * three tests below are what check it.
   */
  it("is not reconstructed by naming every column of a table instead", async () => {
    const rows = await query<{ table_name: string; priv: string }>(
      `with granted as (
         select cp.table_name, cp.privilege_type as priv, count(*) as columns_granted
           from information_schema.column_privileges cp
          where cp.table_schema = 'public'
            and cp.grantee = 'authenticated'
            and cp.privilege_type = 'UPDATE'
          group by 1, 2
       ),
       total as (
         select c.relname as table_name, count(*) as columns_total
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid
          where n.nspname = 'public'
            and c.relkind in ('r', 'p')
            and a.attnum > 0
            and not a.attisdropped
            and a.attgenerated = ''
          group by 1
       )
       select g.table_name, g.priv
         from granted g
         join total t on t.table_name = g.table_name
        where g.columns_granted >= t.columns_total
        order by 1, 2`
    )
    // Not vacuous: there really are UPDATE grants to compare against.
    const [{ updatable }] = await query<{ updatable: number }>(
      `select count(distinct table_name)::int as updatable
         from information_schema.column_privileges
        where table_schema = 'public' and grantee = 'authenticated'
          and privilege_type = 'UPDATE'`
    )
    expect(Number(updatable)).toBeGreaterThan(15)
    expect(
      rows.map((r) => `${r.table_name}.${r.priv}`),
      "every writable column of a table was granted, which is a table-wide grant spelled out"
    ).toEqual([])
  })

  it("is being measured against a real surface, not an empty catalogue", async () => {
    // The guard on every negative assertion in this file: if the enumeration
    // returns nothing, "no violations" means nothing either.
    const [{ tables, grants }] = await query<{ tables: number; grants: number }>(
      `select (select count(*) from pg_class c
                join pg_namespace n on n.oid = c.relnamespace
               where n.nspname = 'public' and c.relkind in ('r', 'p'))::int as tables,
              (select count(*) from information_schema.column_privileges
                where table_schema = 'public' and grantee = 'authenticated'
                  and privilege_type in ('INSERT', 'UPDATE'))::int as grants`
    )
    expect(Number(tables)).toBeGreaterThan(20)
    expect(Number(grants)).toBeGreaterThan(300)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 2. The forbidden column categories
// ═══════════════════════════════════════════════════════════════════════════

/**
 * The rule, one line so it survives the next table: a column may appear in a
 * client write grant only if a client is genuinely the author of that value.
 *
 * Below it is expressed three ways, deliberately overlapping, because each one
 * catches a different way of getting it wrong.
 */
describe("the columns a client is not the author of", () => {
  type Grant = { table_name: string; column_name: string; privilege_type: string }

  const writeGrants = () =>
    query<Grant>(
      `select table_name, column_name, privilege_type
         from information_schema.column_privileges
        where table_schema = 'public'
          and grantee = 'authenticated'
          and privilege_type in ('INSERT', 'UPDATE')
        order by 1, 3, 2`
    )

  const show = (rows: Grant[]) =>
    rows.map((r) => `${r.table_name}.${r.column_name} (${r.privilege_type})`)

  /**
   * Category by NAME, so a table created in step 2 that follows this schema's
   * own conventions is covered on the day it is created.
   *
   *   *_by              attribution. Who did this is recorded from the session.
   *   *_next_number     a numbering counter the assign triggers read.
   *   portal_user_id    portal membership. accept_invitation() is the only
   *                     writer; holding the token is the consent.
   *
   * The two documented exceptions are checked, not asserted: see the test below
   * this one, which requires each to carry the stamp trigger that makes it safe.
   */
  const ATTRIBUTION_KEPT = ["uploaded_by", "deleted_by"] as const

  it("keeps attribution, numbering counters and portal membership off every write grant", async () => {
    const offenders = (await writeGrants()).filter((g) => {
      if (/_next_number$/.test(g.column_name)) return true
      if (g.column_name === "portal_user_id") return true
      if (/_by$/.test(g.column_name)) {
        return !ATTRIBUTION_KEPT.includes(g.column_name as (typeof ATTRIBUTION_KEPT)[number])
      }
      return false
    })
    expect(show(offenders)).toEqual([])
  })

  it("earns the two attribution exceptions with a stamp trigger on every table that keeps them", async () => {
    // uploaded_by and deleted_by stay on their write lists because the same
    // statement that performs the act records it, and the trigger refuses a
    // forged value LOUDLY rather than silently correcting it. Taking them off
    // the grant would replace "recorded from the session" with "permission
    // denied" and lose the signal. That argument is only true while the trigger
    // is actually there, on every table that keeps the column.
    for (const column of ATTRIBUTION_KEPT) {
      const rows = await query<{ table_name: string; has_trigger: boolean }>(
        `select c.relname as table_name,
                exists (
                  select 1 from pg_trigger tg
                   where tg.tgrelid = c.oid
                     and not tg.tgisinternal
                     and pg_get_triggerdef(tg.oid) ilike '%stamp%' || $1 || '%'
                ) as has_trigger
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public'
            and c.relkind in ('r', 'p')
            and exists (
              select 1 from information_schema.column_privileges cp
               where cp.table_schema = 'public'
                 and cp.table_name = c.relname
                 and cp.column_name = $1
                 and cp.grantee = 'authenticated'
                 and cp.privilege_type in ('INSERT', 'UPDATE')
            )
          order by 1`,
        [column]
      )
      expect(rows.length, `nothing keeps ${column}, so the exception is stale`).toBeGreaterThan(0)
      expect(
        rows.filter((r) => !r.has_trigger).map((r) => `${r.table_name}.${column}`),
        `${column} is writable with nothing stamping it from the session`
      ).toEqual([])
    }
  })

  /**
   * Category by MECHANISM, which is the one that survives a table whose columns
   * are named nothing like these.
   *
   * A column the database itself writes is not an input, whatever it is called.
   * This reads every trigger function in public, finds the columns it assigns,
   * and requires each one to be absent from the client write grants — so
   * balance_baisa, total_units, vacant_units, receipt_number, contract_number
   * and invoice_number are derived rather than listed, and so is whatever step 2
   * denormalises next.
   *
   * Two assignment shapes are read, because the schema uses both: a BEFORE
   * trigger writing `new.<col> :=` on its own table, and an AFTER trigger
   * issuing `update public.<other table> set <col> = ...`. The second is why
   * expenses.invoice_number — a VENDOR's invoice number, which the office
   * genuinely types in — is not confused with subscription_invoices.
   * invoice_number, which a sequence issues.
   */
  const MECHANISM_EXEMPT: Record<string, string> = {
    updated_at:
      "touch_updated_at overwrites whatever the client sent on every write, so a client value is discarded rather than trusted",
    // The same two the attribution rule keeps, and for the same reason. They
    // are listed once, up there, and read from there: an exemption that can be
    // stated in two places is an exemption that can drift in one of them.
    ...Object.fromEntries(
      ATTRIBUTION_KEPT.map((column) => [
        column,
        "not a computed figure: the same statement that performs the act records it, and the stamp trigger the test above finds refuses any other author",
      ])
    ),
  }

  const triggerMaintainedColumns = async () => {
    const rows = await query<{ table_name: string; prosrc: string; def: string }>(
      `select c.relname as table_name, p.prosrc, pg_get_triggerdef(tg.oid) as def
         from pg_trigger tg
         join pg_class c on c.oid = tg.tgrelid
         join pg_namespace n on n.oid = c.relnamespace
         join pg_proc p on p.oid = tg.tgfoid
        where n.nspname = 'public' and not tg.tgisinternal`
    )

    const found = new Set<string>()
    for (const row of rows) {
      // `new.<col> :=` lands on the table the trigger is attached to.
      for (const m of row.prosrc.matchAll(/\bnew\.(\w+)\s*:=/gi)) {
        found.add(`${row.table_name}.${m[1].toLowerCase()}`)
      }
      // stamp_actor_column names its column as a trigger argument.
      for (const m of row.def.matchAll(/stamp_actor_column\('(\w+)'\)/gi)) {
        found.add(`${row.table_name}.${m[1].toLowerCase()}`)
      }
      // `update public.<table> set a = …, b = …` lands on the table it names.
      for (const m of row.prosrc.matchAll(
        /\bupdate\s+(?:public\.)?(\w+)(?:\s+(?!set\b)\w+)?\s+set\s+([\s\S]*?)\s+(?:from|where)\b/gi
      )) {
        for (const c of m[2].matchAll(/(\w+)\s*=/g)) {
          found.add(`${m[1].toLowerCase()}.${c[1].toLowerCase()}`)
        }
      }
    }
    return found
  }

  it("derives what the database computes from the triggers, and keeps all of it off the write grants", async () => {
    const maintained = await triggerMaintainedColumns()

    // The derivation itself has to be working, or the assertion is vacuous.
    for (const known of [
      "buildings.total_units",
      "buildings.vacant_units",
      "contracts.balance_baisa",
      "payments.receipt_number",
      "contracts.contract_number",
      "subscription_invoices.invoice_number",
      "owners.deleted_by",
    ]) {
      expect(maintained.has(known), `the trigger scan missed ${known}`).toBe(true)
    }
    // …and not over-reaching onto a column the office really does type in.
    expect(maintained.has("expenses.invoice_number")).toBe(false)

    const offenders = (await writeGrants()).filter(
      (g) =>
        maintained.has(`${g.table_name}.${g.column_name}`) &&
        MECHANISM_EXEMPT[g.column_name] === undefined
    )
    expect(
      show(offenders),
      "a column the database computes is writable by a client token"
    ).toEqual([])
  })

  it("earns the updated_at exemption on every table that grants it", async () => {
    /**
     * The one MECHANISM_EXEMPT entry nothing checked. Its reason is a claim
     * about behaviour — "touch_updated_at overwrites whatever the client sent on
     * every write, so a client value is discarded rather than trusted" — and it
     * is true only while the trigger is on the table in front of the reader. A
     * table that keeps updated_at on its write grant and loses the trigger has a
     * timestamp the client authors, which is a forgeable "last changed" on a
     * record the office may one day have to stand behind.
     *
     * The population is derived: every table that grants a client INSERT or
     * UPDATE on updated_at, whatever it is called and whenever it was added.
     */
    const granted = new Set(
      (await writeGrants()).filter((g) => g.column_name === "updated_at").map((g) => g.table_name)
    )
    expect(granted.size, "nothing keeps updated_at, so the exemption is stale").toBeGreaterThan(10)

    const rows = await query<{ relname: string; has_trigger: boolean }>(
      `select c.relname,
              exists (
                select 1 from pg_trigger tg
                  join pg_proc p on p.oid = tg.tgfoid
                 where tg.tgrelid = c.oid
                   and not tg.tgisinternal
                   and p.proname = 'touch_updated_at'
              ) as has_trigger
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p')
          and c.relname = any ($1::text[])
        order by 1`,
      [[...granted]]
    )
    expect(rows.length).toBe(granted.size)
    expect(
      rows.filter((r) => !r.has_trigger).map((r) => `${r.relname}.updated_at`),
      "updated_at is on this table's write grant with nothing overwriting it, so a client authors the timestamp"
    ).toEqual([])

    // …and the trigger really does assign it, rather than being a trigger of
    // that name which has stopped doing the one thing the exemption claims.
    const [fn] = await query<{ prosrc: string }>(
      `select p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'touch_updated_at'`
    )
    expect(fn, "public.touch_updated_at() is gone and the exemption names it").toBeDefined()
    expect(fn.prosrc).toMatch(/new\.updated_at\s*:=/i)
  })

  /**
   * Category by ROLE IN THE SCHEMA. org_id is derived from the session
   * everywhere in 0006 and never chosen, and a row's own id is not rewritten
   * after the fact — writing either MOVES a row, or repoints it at a different
   * identity, while it keeps every permission the old one had.
   *
   * INSERT is a different question and is deliberately not covered: at insert
   * there is no existing row to move, and the WITH CHECK pins org_id to the
   * session.
   */
  it("keeps identity and organisation off every UPDATE grant", async () => {
    const offenders = (await writeGrants()).filter(
      (g) => g.privilege_type === "UPDATE" && (g.column_name === "id" || g.column_name === "org_id")
    )
    expect(show(offenders)).toEqual([])
  })

  it("keeps every write grant off anon entirely", async () => {
    const rows = await query<{ table_name: string; column_name: string; privilege_type: string }>(
      `select table_name, column_name, privilege_type
         from information_schema.column_privileges
        where table_schema = 'public' and grantee = 'anon'
          and privilege_type in ('INSERT', 'UPDATE', 'DELETE')
          and table_name <> all ($1::text[])`,
      [ANON_FUNNEL]
    )
    expect(show(rows as Grant[])).toEqual([])
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 3. RLS enabled, forced, and at least one policy — as a test, not only a gate
// ═══════════════════════════════════════════════════════════════════════════

describe("row level security", () => {
  it("is enabled AND forced on every table in public", async () => {
    const rows = await query<{ relname: string; enabled: boolean; forced: boolean }>(
      `select c.relname, c.relrowsecurity as enabled, c.relforcerowsecurity as forced
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relkind in ('r', 'p')
          and not (c.relrowsecurity and c.relforcerowsecurity)
        order by 1`
    )
    expect(rows.map((r) => `${r.relname} (enabled=${r.enabled}, forced=${r.forced})`)).toEqual([])
  })

  it("gives every table at least one policy, so none is closed by accident", async () => {
    // A table with RLS on and no policy denies everything, which reads as safe
    // and is actually an unfinished table. It should fail here, not in
    // production when somebody discovers the feature does not work.
    const rows = await query<{ relname: string }>(
      `select c.relname
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relkind in ('r', 'p')
          and not exists (select 1 from pg_policy p where p.polrelid = c.oid)
        order by 1`
    )
    expect(rows.map((r) => r.relname)).toEqual([])
  })

  it("has no policy anywhere whose USING clause is simply true", async () => {
    // There is no `using (true)` in 0006 and there should never be one, except
    // on the anonymous marketing lead form, which is an insert-only funnel with
    // no read grant behind it.
    const rows = await query<{ relname: string; polname: string }>(
      `select c.relname, p.polname
         from pg_policy p
         join pg_class c on c.oid = p.polrelid
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname <> 'leads'
          and (pg_get_expr(p.polqual, p.polrelid) = 'true'
               or pg_get_expr(p.polwithcheck, p.polrelid) = 'true')
        order by 1, 2`
    )
    expect(rows.map((r) => `${r.relname}.${r.polname}`)).toEqual([])
  })

  it("exposes no materialised view to a client role, which no policy could scope", async () => {
    for (const role of CLIENT_ROLES) {
      const rows = await query<{ relname: string }>(
        `select c.relname
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind = 'm'
            and has_table_privilege($1, c.oid, 'select')`,
        [role]
      )
      expect(rows.map((r) => r.relname), `${role} reads a materialised view`).toEqual([])
    }
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 4. Every client-readable view repeats the base table's soft-delete filter
// ═══════════════════════════════════════════════════════════════════════════

describe("the views a client can read", () => {
  /**
   * R4-7, generalised.
   *
   * Every view in this schema is security_invoker = false, which is the point —
   * it is what lets them project a column the caller has no grant on — and it
   * also means row level security on the base table does not apply to them AT
   * ALL. Every predicate the base policy carries has to be restated in the view
   * or it is simply absent, and the one that kept getting dropped is
   * `deleted_at is null`.
   *
   * The base tables are read from pg_depend rather than from a list, so a view
   * added in step 2 over a table nobody here has heard of is still checked.
   */
  const EXEMPT: Record<string, string> = {
    "owners_sensitive.owners":
      "gated at app.has_product_role('property','manager'), and owners_staff_select already shows a manager the removed rows; the view mirrors the base policy exactly rather than being more generous than it",
    "tenants_sensitive.tenants":
      "same shape as owners_sensitive above, on the same manager rung",
  }

  const viewDependencies = () =>
    query<{ view_name: string; base_table: string; def: string }>(
      `select distinct
              v.relname as view_name,
              t.relname as base_table,
              pg_get_viewdef(v.oid, true) as def
         from pg_depend d
         join pg_rewrite r on r.oid = d.objid
         join pg_class v on v.oid = r.ev_class
         join pg_class t on t.oid = d.refobjid
         join pg_namespace nv on nv.oid = v.relnamespace
         join pg_namespace nt on nt.oid = t.relnamespace
        where d.classid = 'pg_rewrite'::regclass
          and d.refclassid = 'pg_class'::regclass
          and nv.nspname = 'public' and nt.nspname = 'public'
          and v.relkind = 'v' and t.relkind in ('r', 'p')
          and v.oid <> t.oid
          and has_table_privilege('authenticated', v.oid, 'select')
          and exists (
            select 1 from pg_attribute a
             where a.attrelid = t.oid and a.attname = 'deleted_at' and not a.attisdropped
          )
        order by 1, 2`
    )

  it("filters deleted_at for every soft-deletable table each one reads", async () => {
    const rows = await viewDependencies()
    expect(rows.length, "no client-readable view reads a soft-deletable table").toBeGreaterThan(10)

    const unfiltered: string[] = []
    for (const row of rows) {
      const key = `${row.view_name}.${row.base_table}`
      if (EXEMPT[key] !== undefined) continue

      // pg_get_viewdef qualifies deleted_at with the alias when the view joins
      // more than one relation and drops the qualifier when it reads exactly
      // one, so both spellings have to be accepted — and the alias has to be
      // resolved back to the base table, or a view that filters ONE of its four
      // joins would pass for all four.
      const aliases = [
        ...row.def.matchAll(/(?:FROM|JOIN)\s+(?:public\.)?(\w+)\s+(\w+)\b/gi),
      ].filter((m) => m[1].toLowerCase() === row.base_table.toLowerCase())
      const relations = [...row.def.matchAll(/(?:FROM|JOIN)\s+(?:public\.)?(\w+)/gi)]

      const qualified = aliases.some((m) =>
        new RegExp(`\\b${m[2]}\\.deleted_at IS NULL`, "i").test(row.def)
      )
      const bare = relations.length === 1 && /(?<!\.)\bdeleted_at IS NULL/i.test(row.def)

      if (!qualified && !bare) unfiltered.push(key)
    }

    expect(
      unfiltered,
      "a view hands a client rows the office has removed, which the base policy hides"
    ).toEqual([])
  })

  it("proves each documented exemption is narrower than the filter it skips", async () => {
    // An allowlist nobody checks is a hole with a comment on it. Both entries
    // claim the same thing — "the caller has to be a manager, and a manager sees
    // removed rows on the base table anyway" — so both claims are read back out
    // of the view definition rather than trusted.
    for (const key of Object.keys(EXEMPT)) {
      const view = key.split(".")[0]
      const [row] = await query<{ def: string }>(
        `select pg_get_viewdef(c.oid, true) as def
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relname = $1`,
        [view]
      )
      expect(row, `${view} is on the exemption list and does not exist`).toBeDefined()
      expect(row.def, `${view} no longer carries the manager gate its exemption rests on`).toMatch(
        /has_product_role\('property'::product, 'manager'::product_role\)/
      )
    }
  })

  it("proves the OTHER half of each exemption: the base policy really does show a manager the removed rows", async () => {
    /**
     * Both entries make TWO claims and only the first was checked. "Gated at
     * app.has_product_role('property','manager')" is about the view — read back
     * above. "…and owners_staff_select already shows a manager the removed rows"
     * is about the BASE TABLE, and it is the half that makes skipping the
     * soft-delete filter safe rather than merely gated: if the base policy ever
     * hides deleted rows from a manager too, this view becomes strictly more
     * generous than the policy it claims to mirror, which is R4-7 exactly.
     */
    for (const key of Object.keys(EXEMPT)) {
      const base = key.split(".")[1]
      const policies = await query<{ polname: string; expr: string }>(
        `select p.polname, coalesce(pg_get_expr(p.polqual, p.polrelid), '') as expr
           from pg_policy p
          where p.polrelid = ('public.' || $1)::regclass and p.polcmd in ('r', '*')
          order by 1`,
        [base]
      )
      expect(policies.length, `${base} has no select policy at all`).toBeGreaterThan(0)
      const shows = policies.filter(
        (p) =>
          /deleted_at IS NULL/i.test(p.expr) &&
          /has_product_role\('property'::product, 'manager'::product_role\)/.test(p.expr)
      )
      expect(
        shows.map((p) => p.polname),
        `no policy on ${base} lets a property manager past deleted_at, so ${key}'s exemption is now more generous than the base table`
      ).not.toEqual([])
    }
  })

  it("hands no view to anon", async () => {
    const rows = await query<{ relname: string }>(
      `select c.relname
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('v', 'm')
          and has_table_privilege('anon', c.oid, 'select')`
    )
    expect(rows.map((r) => r.relname)).toEqual([])
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 5. The helpers that take an organisation id
// ═══════════════════════════════════════════════════════════════════════════

describe("a security-definer helper that takes an organisation id", () => {
  /**
   * The rule as asked for was "not executable by authenticated", and it cannot
   * be had. Verified by execution rather than argued: revoking EXECUTE on
   * app.tenant_ids_for_current_user() from authenticated does not make the
   * policy that calls it fall back to false — it makes the tenant's own SELECT
   * fail with `permission denied for function`. A policy expression is checked
   * against the QUERYING user's privileges, so every helper a policy names has
   * to stay executable by the role the policy defends against. Revoking would
   * have closed maintenance_requests_tenant_portal_insert against the tenant it
   * exists to serve.
   *
   * The security property underneath that proxy is reachable, and it is what is
   * asserted here instead: a helper handed an organisation the caller does not
   * hold must refuse to answer. The guard is checked in the source below and
   * the behaviour is replayed against a real tenant of another office in
   * round-four.test.ts (R4-9) — that pairing is deliberate, because the guard
   * that read the obvious way was NULL rather than false for exactly the caller
   * it was written to stop, and only execution caught it.
   */
  const ACCEPTED_GUARDS = ["caller_holds_org", "is_platform_admin", "current_org_id"] as const

  /**
   * The known set, and the reason this list is hardcoded when nothing else in
   * this file is: a NEW helper of this shape added in step 2 must fail here
   * until somebody writes it an execution probe. The catalogue query finds it
   * automatically; this list is what makes finding it an error.
   */
  const KNOWN = [
    "begin_support_session(p_org_id uuid, p_reason text)",
    // 0041 §4's shared invoice body, guarded in-body since 0042 §4: it refuses
    // unless app.is_billing_caller() or the caller's OWN session holds
    // (current_org_id() = p_org_id and has_org_role('owner')) — exactly the two
    // doors that delegate to it. Probed by execution in
    // founder-command-center.test.ts: the owner's renewal door still opens for
    // their own org, an owner is refused EXECUTE on the core by name, and the
    // schema owner calling it raw for a foreign org is refused by the in-body
    // guard itself rather than by any grant.
    "generate_subscription_invoice_core(p_org_id uuid, p_period_start date)",
    "has_support_session(p_org_id uuid)",
    "portal_product_is_writable(p_org_id uuid, p_product product)",
    "row_entity_in_org(p_kind text, p_id uuid, p_org_id uuid)",
    // 0026's start_impersonation() is deliberately NOT here: it lives in public,
    // not app (the admin surface calls it over the Data API), so this app-only
    // enumeration does not see it. It is probed instead by platform-admin.test.ts
    // and covered by catalogue-invariants' PROBED_BY_HAND.
  ] as const

  /**
   * The second class, added with 0047 and kept deliberately small: helpers that
   * take an organisation id but that NO client role may execute at all —
   * revoked from anon, authenticated and PUBLIC, asserted below by execution
   * privilege rather than by anybody's word. A client can never hand such a
   * helper a foreign organisation, because a client can never call it; the
   * only callers are other definer code that has already decided who is
   * asking. Each entry names why it takes the id and where it is exercised.
   */
  const INTERNAL_ONLY: Record<string, string> = {
    "affiliate_evaluate_org(p_org uuid)":
      "0047's commission engine: recomputes what the referral programme owes for ONE referred office from its paid invoices. Reached only from the two affiliate triggers and record_subscription_settlement (service role); exercised end to end in affiliate-program.test.ts",
  }

  type Fn = {
    proname: string
    args: string
    prosrc: string
    secdef: boolean
    anon_exec: boolean
    public_exec: boolean
    client_exec: boolean
  }

  const orgIdHelpers = () =>
    query<Fn>(
      `select p.proname,
              pg_get_function_identity_arguments(p.oid) as args,
              p.prosrc,
              p.prosecdef as secdef,
              has_function_privilege('anon', p.oid, 'execute')   as anon_exec,
              has_function_privilege('public', p.oid, 'execute') as public_exec,
              has_function_privilege('authenticated', p.oid, 'execute')
                or has_function_privilege('anon', p.oid, 'execute') as client_exec
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app'
          and p.prosecdef
          and exists (
            select 1
              from unnest(coalesce(p.proargnames, array[]::text[])) with ordinality as a(name, ord)
             where a.name ~ 'org'
               and p.proargtypes[a.ord - 1] = 'uuid'::regtype
          )
        order by 1`
    )

  it("is exactly the set somebody has written an execution probe for", async () => {
    const found = (await orgIdHelpers())
      .map((f) => `${f.proname}(${f.args})`)
      .filter((sig) => INTERNAL_ONLY[sig] === undefined)
    expect(
      found,
      "a new helper takes an organisation id: give it a foreign-org probe in round-four.test.ts before adding it here"
    ).toEqual([...KNOWN])
  })

  it("keeps every internal-only helper out of every client's reach", async () => {
    const helpers = await orgIdHelpers()
    const bySig = new Map(helpers.map((f) => [`${f.proname}(${f.args})`, f]))
    for (const [sig, why] of Object.entries(INTERNAL_ONLY)) {
      expect(why.length, `${sig} is listed with no reason`).toBeGreaterThan(40)
      const fn = bySig.get(sig)
      expect(fn, `${sig} is listed as internal-only but does not exist`).toBeDefined()
      expect(fn?.client_exec, `${sig} is listed as internal-only but a client role may execute it`).toBe(false)
    }
  })

  it("binds every one of them to the caller rather than to the argument", async () => {
    const helpers = (await orgIdHelpers()).filter(
      (f) => INTERNAL_ONLY[`${f.proname}(${f.args})`] === undefined
    )
    expect(helpers.length).toBeGreaterThan(0)

    const ungated = helpers.filter(
      (f) => !ACCEPTED_GUARDS.some((guard) => f.prosrc.includes(guard))
    )
    expect(
      ungated.map((f) => `${f.proname}(${f.args})`),
      "a definer helper answers about whatever organisation it is handed"
    ).toEqual([])
  })

  it("is reachable by no unauthenticated caller", async () => {
    // authenticated must keep EXECUTE for the reason above. anon and PUBLIC
    // must not, and that half of the revoke is real.
    const leaky = (await orgIdHelpers()).filter((f) => f.anon_exec || f.public_exec)
    expect(leaky.map((f) => f.proname)).toEqual([])
  })

  it("leaves PUBLIC no execute right anywhere in the helper schema", async () => {
    const rows = await query<{ proname: string }>(
      `select p.proname
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app' and has_function_privilege('public', p.oid, 'execute')
        order by 1`
    )
    expect(rows.map((r) => r.proname)).toEqual([])
  })

  it("pins search_path on every definer function in app and public", async () => {
    // A definer function without a pinned search_path is a definer function the
    // caller chooses the object resolution for.
    const rows = await query<{ nspname: string; proname: string }>(
      `select n.nspname, p.proname
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('app', 'public')
          and p.prosecdef
          and not exists (
            select 1 from unnest(coalesce(p.proconfig, array[]::text[])) as cfg
             where cfg like 'search_path=%'
          )
        order by 1, 2`
    )
    expect(rows.map((r) => `${r.nspname}.${r.proname}`)).toEqual([])
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 6. A property-scoped table answers the product ladder, never the org-wide one
// ═══════════════════════════════════════════════════════════════════════════

describe("the ladder each policy answers to", () => {
  /**
   * Shape 2 of the round-4 fixes, turned into a rule the next product cannot
   * miss.
   *
   * §4 and §7: authority lives in user_product_roles, per product. An org-wide
   * credential — app.has_org_role, app.can_write_shared, app.max_org_role — is
   * correct on the tables an ORGANISATION shares across every product it runs,
   * and it is a cross-product privilege escalation on the tables one product
   * owns. That is R4-3, R4-5, R4-8 and R4-11, four findings with one shape: a
   * daycare manager reaching the property business.
   *
   * Which tables are shared is the ONE thing named here, and it is named as an
   * allowlist rather than derived, so the default for a table added in step 2 is
   * PRODUCT-SCOPED. A new product's tables answer the product ladder or this
   * test names them; joining the shared list is an explicit decision with a
   * reason attached, made once, in a diff somebody reviews.
   */
  const SHARED: Record<string, string> = {
    organizations: "the office itself (§6): its name, brand, registration and locale",
    org_settings:
      "the office's numbering and preferences, owner-only (§2) — shared across every product it runs",
    org_products: "which products the office has bought; Lucent writes it",
    users: "the payroll. One person, one row, however many products they work on",
    user_product_roles:
      "the join between the two ladders. Its own policies scope by the product column, which the check below reads",
    invitations:
      "joining the ORGANISATION is org-wide; joining a PRODUCT's portal is not, and app.can_reach_invitation splits the row by role",
    notifications: "self-addressed only, so the ladder never enters into it",
    nps_responses:
      "the user's own day-90 referral answer to Lucent (§8.17): self-addressed only — nps_self_select/insert/update are user_id = auth.uid() — so no product or org ladder enters into it, exactly like notifications above",
    audit_log:
      "one trail for the whole office. THE SENTENCE THAT USED TO BE HERE ENDED '…app.can_read_audit_entity gates each row by the ladder of the entity it witnesses', which is the same unverified claim catalogue-invariants.test.ts made about the same table, and R6-1 lived in the gap between them: neither list checked that the ladder that function names is the ladder the BASE TABLE uses. audit-ladder.test.ts now derives the audited entity_types from pg_trigger and requires, by execution across the whole seeded cast, that the readers of an entity's audit rows are a subset of the readers of the row it witnesses",
    subscription_invoices: "Lucent's billing of the office (§11), owner-only",
    subscription_invoice_lines: "as above",
    unit_count_snapshots: "as above: what Lucent bills on",
    subscription_adjustments:
      "as above: what the office owes Lucent between two invoices (0064) — a unit restored from the archive mid-month, units added to an annual term — owner-only, written only by Lucent's billing functions",
    sign_in_events:
      "a person's workspace sign-ins (0066): no org_id, keyed to the person; written only by record_sign_in() for the caller's own sign-in, and the one read policy is app.is_platform_admin() — Lucent's own reading of how an account is used, for the quiet review flags. Exercised by ramp-and-archive.test.ts",
    account_flag_reviews:
      "Lucent's review notes ABOUT an office (0066), keyed by subject_org_id like demo_sandboxes: not the office's data and never theirs to read — the one read policy is app.is_platform_admin(), written only by admin_review_account_flag. Exercised by ramp-and-archive.test.ts",
    payment_gateway_connections:
      "the office's merchant account (§8.5.1), owner-only — one account, not one per product",
    payment_webhook_events: "the raw callbacks from that one account",
    leads: "the marketing site's funnel; no organisation exists yet",
    checkout_requests:
      "the marketing site's checkout funnel (0038): like leads, the row precedes every customer relationship — no org_id, no ladder, insert-only for anon and Lucent's to work under service_role",
    platform_admins:
      "Lucent's level-1 admin roster (§11): who at Lucent may cross org lines. It carries no org_id at all and answers to app.is_platform_admin() / self (user_id = auth.uid()), never to any product or org-wide ladder, so the product-scoped rules below do not apply to it",
    impersonation_sessions:
      "Lucent's time-boxed act-as sessions (§4, §11): admin-owned and cross-org by design. Its one policy is gated on app.is_platform_admin() and the admin's own auth.uid(); no customer holds a role on it and no product or org ladder decides its rows",
    mfa_recovery_codes:
      "single-use two-factor backup codes (§16, 0029), keyed to auth.users rather than to any org: self-addressed only — mfa_recovery_codes_self_select is user_id = auth.uid() — so like notifications and nps_responses above, no product or org ladder enters into it. The hash is off the client grant entirely and the codes are minted and consumed by SECURITY DEFINER functions",
    demo_sandboxes:
      "Lucent's registry of visitors' throwaway demo copies (0046): which sandbox, cloned from which template, which auth users it minted, when it dies. It is Lucent's bookkeeping about a visitor, not an office's records — no customer holds a role on it, its one read policy is Lucent's own app.is_platform_admin(), and every write is a service-role door (clone, touch, delete). Like impersonation_sessions above, no product or org ladder decides its rows",
    affiliates:
      "the referral programme's partners (0047): Lucent's own relationship with a person who refers clients — no org_id, no client grant, the one policy is app.is_platform_admin(), and a partner reaches their own row only through the definer functions affiliate_portal / affiliate_update_profile, keyed on auth.uid()",
    affiliate_clicks: "visits counted for a partner's link (0047): Lucent's analytics, service-role writes, admin reads, no client grant",
    affiliate_referrals:
      "a client reaching checkout with a partner's code (0047). Names the office it became in referred_org_id, but the row is Lucent's record of WHO referred them, not the office's data — the office holds no role on it and never reads it; partners read a masked projection through affiliate_portal()",
    affiliate_commissions: "what Lucent owes a partner (0047): service-role and aal2-admin writes through definer functions, admin reads, no client grant",
    affiliate_payouts: "what Lucent paid a partner (0047): aal2-admin writes through a definer function, admin reads, no client grant",
    affiliate_events: "the referral programme's append-only trail (0047): written only by definer functions, read only by the admin",
    admin_notifications: "Lucent's own notification centre (0047): platform events for the founder, no org and no customer anywhere near it",
    prospects:
      "Lucent's own sales pipeline (0052): offices and people who asked for a demo, before any of them is a customer — no org_id, no client grant, the one policy is app.is_platform_admin(), the website writes only through the service-role door prospect_submit, and the admin through definer functions gated on app.require_affiliate_admin. Exercised by prospects.test.ts",
    subscription_settlements:
      "what a subscription payment actually netted Lucent after the processor's fee (0047). Lucent's commercial data about its OWN costs — the office never reads it, and the one policy is app.is_platform_admin()",
    map_buildings:
      "Lucent's own field survey of Oman's buildings (0067): pins the founder drops from a car, before any of them is a customer — no org_id, the one read policy is app.is_platform_admin(), and every write is a definer function gated on app.require_affiliate_admin. Exercised by oman-map.test.ts",
    map_offices: "as above: the real estate offices found on the same drives (0067)",
    map_visits: "as above: the calls, visits and status changes against a pin (0067)",
    map_geocode_cache:
      "as above: reverse-geocoded place names by rounded coordinate (0067), written only by the server's service-role door map_set_place",
    map_tracks:
      "the founder's recorded drives on the field map (0069): Lucent's own survey data, no org_id, read only by app.is_platform_admin(), written only by map_track_upload / map_track_delete gated on app.require_affiliate_admin. Exercised by oman-map.test.ts",
    map_track_chunks: "as above: the drives' paths, chunk by chunk (0069)",
    map_contacts:
      "the people behind a surveyed building or office (0070): Lucent's own prospecting data, no org_id, read only by app.is_platform_admin(), written only by map_contact_upsert / map_contact_delete and the capture doors, all gated on app.require_affiliate_admin. Exercised by oman-map.test.ts",
  }

  const ORG_WIDE = ["has_org_role", "can_write_shared", "max_org_role"] as const
  const PRODUCT_OR_SCOPED = [
    "has_product_role",
    "can_write_product",
    "can_grant_product_role",
    "has_support_session",
    "is_platform_admin",
    // the portal ladders: a landlord and a tenant hold no product role at all
    "owner_ids_for_current_user",
    "owned_building_ids",
    // 0057: the units a landlord holds now, and the buildings that hold them
    "owned_unit_ids",
    "owner_visible_unit_ids",
    "owner_visible_building_ids",
    "tenant_ids_for_current_user",
    "tenant_contract_ids",
    "tenant_unit_ids",
    "tenant_building_ids",
    "tenant_can_read_utility_bill",
    "document_visible_to_owner",
    "document_visible_to_tenant",
    "portal_org_ids",
  ] as const

  type Policy = { relname: string; polname: string; expr: string }

  const propertyScopedPolicies = () =>
    query<Policy>(
      `select c.relname, p.polname,
              coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' ||
              coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') as expr
         from pg_policy p
         join pg_class c on c.oid = p.polrelid
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname <> all ($1::text[])
        order by 1, 2`,
      [Object.keys(SHARED)]
    )

  it("names only tables that exist as shared, so a rename fails here", async () => {
    const rows = await query<{ relname: string }>(
      `select c.relname from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p')`
    )
    const present = new Set(rows.map((r) => r.relname))
    expect(Object.keys(SHARED).filter((t) => !present.has(t))).toEqual([])
  })

  /**
   * The half of this allow-list that R6-1 walked through.
   *
   * Being on this list means "an org-wide credential is the right ladder here",
   * and for most of these that is simply true — the office's name, its payroll,
   * its numbering. But four of them carry a `product` COLUMN, which is the
   * schema stating that some of their rows belong to ONE product, and an
   * org-wide credential over a per-product row is the cross-product escalation
   * §4 forbids wearing a shared table's clothes.
   *
   * So a shared table that names a product has to decide per row, and the ways
   * of deciding are enumerated rather than the tables: the policy tests the
   * product on the row, or it is the org owner's alone (§2's recovery path), or
   * it is self-addressed, or it is Lucent's logged support boundary. Anything
   * else is membership deciding a per-product question.
   */
  const PRODUCT_COLUMN_EXEMPT: Record<string, string> = {
    org_products:
      "§4's product switcher, which is on every screen: every member reads WHICH products the office has bought, and that is the feature. What the row could otherwise disclose — billed_quantity, unit_rate_baisa, the billing cycle — is withheld from the member grant column by column and reached through the owner-gated public.org_product_billing instead. That withholding is checked below, and it is the whole of what makes this exception safe.",
    subscription_invoice_lines:
      "the product named on this row is a LINE ITEM on Lucent's invoice TO the office, not a row of the office's own per-product data. §11 makes the invoice the org owner's and Lucent's, so the right ladder here is the org owner and not the product — and the platform's half is app.is_platform_admin() without a support session on purpose, because Lucent's own billing of a customer is not that customer's records. Checked below: every policy on it is either Lucent's own or gated on app.has_org_role('owner').",
  }

  const ROW_SCOPED = [
    "product", // the policy tests the product on the row it is deciding about
    "has_org_role('owner'::product_role)", // §2: the org owner, deliberately
    "auth.uid()", // self-addressed
    "has_support_session", // Lucent, and only with the audit row already written
  ] as const

  it("decides per row on every shared table that names a product", async () => {
    const productTables = await query<{ relname: string }>(
      `select c.relname
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         join pg_attribute a on a.attrelid = c.oid
                            and a.attname = 'product'
                            and not a.attisdropped
        where n.nspname = 'public' and c.relkind in ('r', 'p')
          and c.relname = any ($1::text[])
        order by 1`,
      [Object.keys(SHARED)]
    )
    expect(
      productTables.length,
      "no shared table carries a product column, so this rule checks nothing"
    ).toBeGreaterThan(2)

    const offenders: string[] = []
    for (const { relname } of productTables) {
      if (PRODUCT_COLUMN_EXEMPT[relname] !== undefined) continue
      const policies = await query<{ polname: string; expr: string }>(
        `select p.polname,
                coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' ||
                coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') as expr
           from pg_policy p
          where p.polrelid = ('public.' || $1)::regclass
          order by 1`,
        [relname]
      )
      expect(policies.length, `${relname} has no policies at all`).toBeGreaterThan(0)
      for (const policy of policies) {
        if (!ROW_SCOPED.some((marker) => policy.expr.includes(marker))) {
          offenders.push(`${relname}.${policy.polname}`)
        }
      }
    }
    expect(
      offenders,
      "a shared table's row names a product and this policy decides without looking at it: an org-wide credential is answering a per-product question"
    ).toEqual([])
  })

  it("earns both product-column exceptions with the claim each of them makes", async () => {
    for (const [table, reason] of Object.entries(PRODUCT_COLUMN_EXEMPT)) {
      expect(reason.length, `${table} is exempt with no reason`).toBeGreaterThan(60)
      const readable = await query<{ attname: string }>(
        `select a.attname
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
          where n.nspname = 'public' and c.relname = $1
            and has_column_privilege('authenticated', c.oid, a.attnum, 'select')
          order by 1`,
        [table]
      )
      expect(readable.length, `${table} is exempt and readable by nobody`).toBeGreaterThan(0)
    }

    // org_products: the switcher tells a member WHICH products, and nothing
    // about what the office pays for them.
    const switcher = await query<{ attname: string }>(
      `select a.attname
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
        where n.nspname = 'public' and c.relname = 'org_products'
          and has_column_privilege('authenticated', c.oid, a.attnum, 'select')`
    )
    expect(
      switcher
        .map((r) => r.attname)
        .filter((name) => /^(billed_quantity|unit_rate_baisa|billing_cycle)$/.test(name)),
      "org_products now hands every member of the office Lucent's commercial terms with it, and the exception rested on it not doing that"
    ).toEqual([])

    // subscription_invoice_lines: the office-facing half is the org owner's.
    const lines = await query<{ polname: string; expr: string }>(
      `select p.polname,
              coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' ||
              coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') as expr
         from pg_policy p
        where p.polrelid = 'public.subscription_invoice_lines'::regclass
        order by 1`
    )
    expect(lines.length).toBeGreaterThan(0)
    expect(
      lines
        .filter((p) => !/is_platform_admin|has_support_session/.test(p.expr))
        .filter((p) => !/has_org_role\('owner'::product_role\)/.test(p.expr))
        .map((p) => p.polname),
      "a policy on Lucent's own invoice lines is neither Lucent's nor the org owner's, so the exception's claim has stopped holding"
    ).toEqual([])
  })

  it("uses no org-wide credential on any product-scoped table", async () => {
    const policies = await propertyScopedPolicies()
    expect(policies.length, "the property tables have no policies at all").toBeGreaterThan(40)

    const offenders = policies.filter((p) => ORG_WIDE.some((helper) => p.expr.includes(helper)))
    expect(
      offenders.map((p) => `${p.relname}.${p.polname}`),
      "a product-scoped table answers a credential held on some OTHER product"
    ).toEqual([])
  })

  it("gives every one of them a product or portal ladder rather than bare membership", async () => {
    // The other half: an org-wide helper absent is not the same as a product
    // ladder present. `using (org_id = app.current_org_id())` names no ladder at
    // all and would pass the test above while letting the office's newcomer —
    // who holds no role on anything — read a customer's contracts.
    const policies = await propertyScopedPolicies()
    const laddereless = policies.filter(
      (p) => !PRODUCT_OR_SCOPED.some((helper) => p.expr.includes(helper))
    )
    expect(
      laddereless.map((p) => `${p.relname}.${p.polname}`),
      "a product-scoped policy rests on membership rather than on a role"
    ).toEqual([])
  })

  it("scopes the shared tables that carry a per-product column by that column", async () => {
    // user_product_roles is on the shared list because it IS the join between
    // the ladders, and the thing that makes that safe is that its manager
    // policies test the product on the row rather than the caller's best role
    // anywhere. R4-8 was this test failing.
    const rows = await query<Policy>(
      `select c.relname, p.polname,
              coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' ||
              coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') as expr
         from pg_policy p
         join pg_class c on c.oid = p.polrelid
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = 'user_product_roles'
          and p.polname like '%manager%'
        order by 2`
    )
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(
        /can_grant_product_role\(product\)|can_read_product_roles\(product\)/.test(row.expr),
        `${row.polname} does not test the product on the row it is deciding about`
      ).toBe(true)
    }
  })

  it("keeps the platform's own cross-org reach behind a logged session on customer data", async () => {
    // app.is_platform_admin() alone is Lucent's level-1 billing surface. On a
    // customer table it has to be app.has_support_session(), which cannot be
    // true unless the audit row was written first. R4-1 was one policy that had
    // drifted back to the first form.
    const policies = await propertyScopedPolicies()
    const unlogged = policies.filter(
      (p) => p.expr.includes("is_platform_admin") && !p.expr.includes("has_support_session")
    )
    expect(
      unlogged.map((p) => `${p.relname}.${p.polname}`),
      "a platform admin reads a customer's records with nothing written down"
    ).toEqual([])
  })
})
