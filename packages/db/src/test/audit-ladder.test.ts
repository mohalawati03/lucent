import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole } from "../migrations"
import { addSecondProduct, createWorld, type CrossProductActors, type World } from "./world"

/**
 * ══════════════════════════════════════════════════════════════════════════
 *  THE TRAIL IS NEVER WIDER THAN THE ROW IT WITNESSES.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * R6-1 lived through 355 tests, and it did not survive because anybody argued
 * for it. It survived because TWO ALLOW-LISTS EXCUSED audit_log WITH THE SAME
 * UNVERIFIED SENTENCE:
 *
 *   catalogue-invariants.test.ts, TABLE_WIDE_SELECT_ALLOWED
 *     "…which rows a caller sees is app.can_read_audit_entity() row by row,
 *      gated on the ladder of the entity each row witnesses"
 *
 *   invariants.test.ts, the org-wide-ladder allow-list
 *     "one trail for the whole office; app.can_read_audit_entity gates each row
 *      by the ladder of the entity it witnesses"
 *
 * Both sentences are about the same function and both are true as written. What
 * neither of them checked — what nothing in the suite checked — is whether THE
 * LADDER THAT FUNCTION NAMES IS THE ONE THE BASE TABLE USES. It was not. Round 5
 * moved public.invitations onto app.can_reach_invitation(role, product) and put
 * invitations under the audit trigger in the same pass, while the audit map left
 * 'invitations' sitting in the org-manager branch. A ('daycare', 'manager') read
 * 0 rows from invitations and then read the copy instead: a landlord's and a
 * tenant's email, phone, role and linked_entity_id — which names which customer
 * each portal identity belongs to.
 *
 * The test author's own principle, written at the top of both files, is that
 * "every allow-list entry is verified, not trusted". It was applied to one list
 * and not to these two.
 *
 * ── what this file does instead ────────────────────────────────────────────
 *
 * DERIVE, DO NOT LIST. Nothing below names an entity_type, a ladder or an
 * expected answer. It reads the audit TRIGGERS out of pg_trigger, so the
 * population is whatever the schema actually witnesses; it runs REAL QUERIES as
 * every actor in the fixture's cast; and it compares two sets it computed:
 *
 *   { actors who can read this entity's rows in audit_log }
 *     ⊆ { actors who can read the underlying row in the base table }
 *
 * A ceiling, not an equality — 0006 argues that case at length and this file
 * agrees with it: an audit row may be readable by FEWER people than the row
 * itself (a property staff member does not get a slice of the evidence table
 * just because their own role grant is in it), and it may never be readable by
 * MORE. Narrower is safe; wider is R6-1.
 *
 * The consequence worth having: the next table to get an audit trigger is
 * checked on the day it gets one, by a test nobody has to remember to write,
 * and the failure names the entity_type and the actor.
 */

let world: World
let cast: CrossProductActors

/** Lucent's own identity, holding an open support session on org A. */
let supportAdmin: { authId: string; email: string }
/** The same credential with nothing logged: §11's level-1 surface. */
let unloggedAdmin: { authId: string; email: string }

/** Captured before anything mutates it, so the negative controls can put it back. */
let originalCanReadAuditEntity: string

const ADMIN_CLAIMS = { app_metadata: { lucent_platform_admin: true } }

type Reader = {
  label: string
  actor: Record<string, unknown>
  /** Lucent, rather than the office or one of its customers. */
  platform: boolean
}

let CAST: Reader[]

beforeAll(async () => {
  world = await createWorld()
  cast = await addSecondProduct(world)

  supportAdmin = { authId: world.platformAdmin.authId, email: world.platformAdmin.email }
  unloggedAdmin = { authId: randomUUID(), email: "unlogged@lucent.test" }
  await world.db.query("insert into auth.users (id, email) values ($1, $2)", [
    unloggedAdmin.authId,
    unloggedAdmin.email,
  ])

  // The session has to be opened through app.begin_support_session(), which
  // writes its own audit row first: no audit row, no access.
  await asRole(
    world.db,
    { userId: supportAdmin.authId, email: supportAdmin.email, claims: ADMIN_CLAIMS },
    (tx) => tx.query("select app.begin_support_session($1, 'audit ladder invariant')", [world.a.id])
  )

  const [fn] = await world.db
    .query<{ def: string }>(
      `select pg_get_functiondef(p.oid) as def
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app' and p.proname = 'can_read_audit_entity'`
    )
    .then((r) => r.rows)
  originalCanReadAuditEntity = fn.def

  const person = (a: { authId: string; email: string }) => ({ userId: a.authId, email: a.email })

  CAST = [
    { label: "the org owner", actor: person(world.a.owner), platform: false },
    { label: "a property manager", actor: person(world.a.manager), platform: false },
    { label: "a property staff member", actor: person(world.a.staff), platform: false },
    { label: "a manager of an unrelated product (daycare)", actor: person(cast.daycareManager), platform: false },
    { label: "a role on a product the office never bought (gym)", actor: person(cast.ghostOwner), platform: false },
    { label: "a newcomer holding no product role at all", actor: person(cast.newcomer), platform: false },
    { label: "a landlord", actor: person(world.a.landlord), platform: false },
    { label: "a tenant", actor: person(world.a.tenant), platform: false },
    { label: "a landlord of ANOTHER office", actor: person(world.b.landlord), platform: false },
    { label: "a property manager of ANOTHER office", actor: person(world.b.manager), platform: false },
    {
      label: "Lucent support, holding an open support session",
      actor: { ...person(supportAdmin), claims: ADMIN_CLAIMS },
      platform: true,
    },
    {
      label: "Lucent support with nothing logged",
      actor: { ...person(unloggedAdmin), claims: ADMIN_CLAIMS },
      platform: true,
    },
    { label: "anon", actor: { role: "anon" }, platform: false },
  ]
}, 180_000)

afterAll(async () => {
  await world.db.close()
})

const catalogue = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  world.db.query<R>(sql, params).then((r) => r.rows)

/**
 * A read that answers "did this actor get this row" and never throws. A missing
 * column grant, a missing table grant and an empty result are the same answer to
 * the question this file asks, and only one of the three raises.
 */
const readIds = async (actor: Record<string, unknown>, sql: string, params: unknown[] = []) => {
  try {
    const rows = await asRole(world.db, actor as never, (tx) =>
      tx.query<{ id: string }>(sql, params)
    )
    return new Set(rows.map((r) => r.id))
  } catch {
    return new Set<string>()
  }
}

/** How many rows of a relation an actor actually gets back, refusals included. */
const countVisible = async (actor: Record<string, unknown>, relation: string) => {
  try {
    const rows = await asRole(world.db, actor as never, (tx) =>
      tx.query<{ n: number }>(`select count(*)::int as n from public.${relation}`)
    )
    return Number(rows[0]?.n ?? 0)
  } catch {
    return 0
  }
}

/** Every table carrying app.record_audit_row(), read from pg_trigger. */
const auditedTables = () =>
  catalogue<{ relname: string }>(
    `select distinct c.relname
       from pg_trigger tg
       join pg_class c on c.oid = tg.tgrelid
       join pg_namespace n on n.oid = c.relnamespace
       join pg_proc p on p.oid = tg.tgfoid
      where n.nspname = 'public'
        and not tg.tgisinternal
        and p.proname = 'record_audit_row'
      order by 1`
  ).then((rows) => rows.map((r) => r.relname))

type Measurement = {
  /** entity_type -> the audit rows every actor can see, by the id they witness. */
  auditByType: Map<string, Map<string, Set<string>>>
  /** table -> ids that still exist, read past every policy. */
  liveByTable: Map<string, Set<string>>
  /** label -> table -> the base rows that actor can actually read. */
  baseByReader: Map<string, Map<string, Set<string>>>
  tables: string[]
}

/**
 * Both halves of the comparison, computed by execution. Two queries per actor
 * per table and nothing read off the catalogue except WHICH tables to ask about.
 */
const measure = async (): Promise<Measurement> => {
  const tables = await auditedTables()

  const liveByTable = new Map<string, Set<string>>()
  for (const table of tables) {
    const rows = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ id: string }>(`select id from public.${table}`)
    )
    liveByTable.set(table, new Set(rows.map((r) => r.id)))
  }

  const auditByType = new Map<string, Map<string, Set<string>>>()
  const baseByReader = new Map<string, Map<string, Set<string>>>()

  for (const reader of CAST) {
    let seen: Array<{ entity_type: string; entity_id: string }> = []
    try {
      seen = await asRole(world.db, reader.actor as never, (tx) =>
        tx.query<{ entity_type: string; entity_id: string }>(
          "select entity_type, entity_id from public.audit_log"
        )
      )
    } catch {
      seen = []
    }
    for (const row of seen) {
      if (!auditByType.has(row.entity_type)) auditByType.set(row.entity_type, new Map())
      const byReader = auditByType.get(row.entity_type)!
      if (!byReader.has(reader.label)) byReader.set(reader.label, new Set())
      byReader.get(reader.label)!.add(row.entity_id)
    }

    const perTable = new Map<string, Set<string>>()
    for (const table of tables) {
      perTable.set(table, await readIds(reader.actor, `select id from public.${table}`))
    }
    baseByReader.set(reader.label, perTable)
  }

  return { auditByType, liveByTable, baseByReader, tables }
}

/**
 * The invariant itself, as a list of sentences. Every entry names the
 * entity_type and the actor, because a developer adding a table in build step 2
 * will read the failure and not this file.
 */
const violationsOf = (m: Measurement, only?: (r: Reader) => boolean): string[] => {
  const found: string[] = []
  for (const table of m.tables) {
    const live = m.liveByTable.get(table)!
    const byReader = m.auditByType.get(table) ?? new Map<string, Set<string>>()
    for (const reader of CAST) {
      if (only && !only(reader)) continue
      const witnessed = byReader.get(reader.label)
      if (!witnessed) continue
      const base = m.baseByReader.get(reader.label)!.get(table)!
      // Only rows that still exist: "who may read the row it witnesses" has no
      // answer once the row is purged, and §11 keeps the trail past the record.
      const leaked = [...witnessed].filter((id) => live.has(id) && !base.has(id))
      if (leaked.length > 0) found.push(`${table} → ${reader.label}`)
    }
  }
  return [...new Set(found)].sort()
}

const withAuditFunction = async (sql: string, run: () => Promise<void>) => {
  try {
    await world.db.exec(sql)
    await run()
  } finally {
    await world.db.exec(originalCanReadAuditEntity)
  }
}

describe("the audit trail against the rows it witnesses", () => {
  it("is measured against a real population: real triggers, real rows, real readers", async () => {
    // "No violations" over an empty set is not a result. Every number below is
    // the thing that makes the assertion after it mean something.
    const m = await measure()
    expect(m.tables.length, "no table carries an audit trigger at all").toBeGreaterThan(5)
    expect(CAST.length).toBeGreaterThan(9)
    expect(CAST.filter((r) => r.platform).length, "Lucent is not in the cast").toBe(2)

    const unwitnessed = m.tables.filter((t) => {
      const live = m.liveByTable.get(t)!
      const service = m.auditByType.get(t)
      // Somebody in the cast has to be able to see at least one audit row about a
      // row that still exists, or this entity_type is not being checked at all.
      return (
        service === undefined ||
        ![...service.values()].some((ids) => [...ids].some((id) => live.has(id)))
      )
    })
    expect(
      unwitnessed,
      "this audited table has no readable audit row about a live row in the fixture, so the invariant below is vacuous for it: seed one, or the next widening of its ladder goes unnoticed"
    ).toEqual([])

    // …and the base halves are not all empty either, or the subset is trivial.
    const totalBase = CAST.reduce(
      (n, r) =>
        n + m.tables.reduce((k, t) => k + m.baseByReader.get(r.label)!.get(t)!.size, 0),
      0
    )
    expect(totalBase).toBeGreaterThan(20)
  }, 180_000)

  /**
   * THE OFFICE HALF, WITH NO EXCEPTIONS.
   *
   * Every actor who is not Lucent: the office's own people, its customers'
   * portal identities, another office's people, and anon. R6-1 lived here, and
   * nothing on this side is allowed a deviation — an entry here would be the
   * same unchecked sentence again, one file further along.
   */
  it("hands no office or portal identity a row of the trail it could not read on the table", async () => {
    const m = await measure()
    expect(
      violationsOf(m, (r) => !r.platform),
      "this entity_type's audit rows are readable by somebody the witnessed row is not. app.can_read_audit_entity() and the base table's SELECT policy have drifted apart — call the base table's own helper on the witnessed row rather than restating its rule."
    ).toEqual([])
  }, 180_000)

  /**
   * THE PLATFORM HALF, which is where this invariant found something on the day
   * it was written. See the residual below: the deviation is named, its root
   * cause is asserted separately, and the entry goes stale the moment somebody
   * closes it.
   */
  /**
   * Empty, and that is the assertion. This invariant found its own residual on
   * the day it was written — invitations was the one audited table with no
   * *_platform_select policy, so Lucent read the audit copy of an invitation
   * while being refused the row — and 0006 now carries the policy. A new entry
   * here is a leak, not a note: an audit row must never be readable by someone
   * the row it witnesses is not.
   */
  const PLATFORM_RESIDUALS: Record<string, string> = {}

  it("carries the platform-ladder residual and nothing else, and the residual is stale the day it is fixed", async () => {
    const m = await measure()
    const found = violationsOf(m, (r) => r.platform)
    for (const [key, why] of Object.entries(PLATFORM_RESIDUALS)) {
      expect(why, `${key} is excused with no reason`).toMatch(/RESIDUAL/)
      expect(why.length).toBeGreaterThan(200)
    }
    expect(
      found,
      "the platform ladder's deviation from the base tables has changed. A new entry is a leak; a missing one is a repair, and the entry that named it has to go."
    ).toEqual(Object.keys(PLATFORM_RESIDUALS))
  }, 180_000)

  it("leaves every audited table reachable by Lucent on the table, not only in the trail", async () => {
    // The repair stated as a schema fact rather than as prose: every audited
    // table carries a platform SELECT policy, so the trail can never be the only
    // way Lucent reaches a customer's row. invitations was the exception; if any
    // table loses its policy, the trail becomes wider than the table again.
    const tables = await auditedTables()
    const platformPolicied = await catalogue<{ relname: string }>(
      `select distinct c.relname
         from pg_policy p
         join pg_class c on c.oid = p.polrelid
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and p.polcmd in ('r', '*')
          and coalesce(pg_get_expr(p.polqual, p.polrelid), '') ~ 'has_support_session'
        order by 1`
    ).then((rows) => new Set(rows.map((r) => r.relname)))

    expect(
      tables.filter((t) => !platformPolicied.has(t)),
      "an audited table has no platform SELECT policy, so Lucent reads its rows only as audit copies. That asymmetry is what made the trail wider than the table."
    ).toEqual([])

    // …and audit_log itself does admit Lucent under a session, which is the
    // other half of the asymmetry.
    expect(platformPolicied.has("audit_log")).toBe(true)
  })
})

/**
 * The controls. An invariant that has never been seen to fail is an invariant
 * nobody has tested, so each of these reinstates a real defect in-process,
 * proves this file names it, and puts the schema back.
 */
describe("the invariant, shown failing", () => {
  it("names the entity_type and the actor when a ladder drifts wider than its base table (R6-1)", async () => {
    // Verbatim the shape that shipped: 'invitations' left in the org-manager
    // branch while the base table moved onto app.can_reach_invitation().
    await withAuditFunction(
      `create or replace function app.can_read_audit_entity(
         p_entity_type text, p_row jsonb
       ) returns boolean
       language sql stable set search_path = public, pg_temp
       as $fn$
         select case
           when p_entity_type in (
             'owners', 'tenants', 'buildings', 'building_owners', 'units', 'contracts',
             'cheques', 'rent_charges', 'payments', 'expenses', 'utility_bills',
             'maintenance_requests', 'documents', 'payment_webhook_events'
           ) then app.has_product_role('property', 'manager')
           when p_entity_type in (
             'payment_gateway_connections', 'subscription_invoices',
             'subscription_invoice_lines', 'unit_count_snapshots'
           ) then app.has_org_role('owner')
           when p_entity_type in (
             'organization', 'organizations', 'org_settings', 'org_products', 'users',
             'invitations', 'user_product_roles', 'notifications'
           ) then app.has_org_role('manager')
           else false
         end
       $fn$;`,
      async () => {
        const m = await measure()
        const office = violationsOf(m, (r) => !r.platform)
        expect(office).toContain("invitations → a manager of an unrelated product (daycare)")
        expect(office).toContain(
          "user_product_roles → a manager of an unrelated product (daycare)"
        )
        // …and the office half is exactly what this file asserts empty, so the
        // real assertion above would have failed on the same input.
        expect(office.length).toBeGreaterThan(1)
      }
    )

    // Restored: the invariant is clean again on the office half.
    const m = await measure()
    expect(violationsOf(m, (r) => !r.platform)).toEqual([])
  }, 240_000)

  it("covers a table on the day it gets a trigger, with no edit here (R6-3's latent half)", async () => {
    /**
     * The half of R6-1 that had not leaked yet. 'notifications' sat in the
     * org-manager branch of the audit map with no trigger on the table, so it
     * was the same defect waiting for somebody to add one — which is exactly
     * what round 5 did to invitations.
     *
     * This adds the trigger and restores the pre-fix branch, and the invariant
     * finds it without knowing the table exists. The base rule is
     * notifications_self_select, `user_id = auth.uid()`: a notification is
     * addressed to one person.
     */
    const notified = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ id: string }>(
        "select id from public.notifications where org_id = $1 and user_id = $2",
        [world.a.id, world.a.owner.authId]
      )
    )
    expect(notified.length).toBeGreaterThan(0)

    try {
      await world.db.exec(
        `create trigger notifications_audit
           after insert or update or delete on public.notifications
           for each row execute function app.record_audit_row()`
      )
      await withAuditFunction(
        `create or replace function app.can_read_audit_entity(
           p_entity_type text, p_row jsonb
         ) returns boolean
         language sql stable set search_path = public, pg_temp
         as $fn$
           select case
             when p_entity_type in ('notifications') then app.has_org_role('manager')
             else false
           end
         $fn$;`,
        async () => {
          await asRole(world.db, { role: "service_role" }, (tx) =>
            tx.query("update public.notifications set read_at = now() where id = $1", [
              notified[0].id,
            ])
          )

          const m = await measure()
          expect(m.tables, "the trigger scan did not pick the new table up").toContain(
            "notifications"
          )
          const office = violationsOf(m, (r) => !r.platform)
          expect(office).toContain("notifications → a property manager")
          expect(office).toContain(
            "notifications → a manager of an unrelated product (daycare)"
          )
        }
      )
    } finally {
      await world.db.exec("drop trigger if exists notifications_audit on public.notifications")
      await asRole(world.db, { role: "service_role" }, (tx) =>
        tx.query("delete from public.audit_log where entity_type = 'notifications'")
      )
    }

    const m = await measure()
    expect(m.tables).not.toContain("notifications")
    expect(violationsOf(m, (r) => !r.platform)).toEqual([])
  }, 240_000)
})

/**
 * The other half of the brief: every allow-list entry verified BY EXECUTION.
 *
 * TABLE_WIDE_SELECT_ALLOWED in catalogue-invariants.test.ts excuses thirteen
 * tables from naming their columns, and every entry rests on the same claim —
 * "the grant is wide, the POLICY is what decides". That claim is checkable and
 * was checked for nobody. The population here is derived from the catalogue
 * rather than from the list, so a thirteenth table that acquires a table-wide
 * grant is covered without an edit.
 */
describe("a table-wide SELECT grant, against what the policies actually hand out", () => {
  const tableWideReadable = () =>
    catalogue<{ relname: string }>(
      `select c.relname
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relkind in ('r', 'p')
          and c.relname <> 'leads'
          and has_table_privilege('authenticated', c.oid, 'select')
        order by 1`
    ).then((rows) => rows.map((r) => r.relname))

  it("is held by a real set of tables", async () => {
    expect((await tableWideReadable()).length).toBeGreaterThan(8)
  })

  /**
   * Tables whose rightful reader is LUCENT rather than anyone in the office:
   * for these, "nobody in the office cast reads it" is not a dead policy, it IS
   * the discrimination — total, against every customer identity there is. The
   * entry's claim is checked both ways below: every office actor reads zero
   * rows, AND the platform admin actually reads a seeded row, so a policy that
   * had quietly started refusing everybody (grant as the only rule) still
   * fails here.
   */
  const PLATFORM_DESK: Record<string, string> = {
    checkout_requests:
      "0041 §1: a purchase request is addressed TO Lucent — the admin checkout queue is the one reader, and checkout_requests_admin_select scopes every row to app.is_platform_admin(). A signed-in customer holds the table-wide grant and reads zero rows, which is exactly the shape 0041's own comment promises.",
  }

  it("discriminates on every one of them: the grant is wide and the policy is not", async () => {
    // The claim under all the entries. A table-wide grant is only survivable
    // while the policy behind it refuses somebody — and "somebody" has to be an
    // authenticated member of the same organisation, not merely anon, or the
    // grant is doing the work and the policy is decoration.
    const tables = await tableWideReadable()
    const office = CAST.filter((r) => !r.platform && (r.actor as { userId?: string }).userId)
    const platformReader = CAST.find(
      (r) => r.label === "Lucent support, holding an open support session"
    )!

    // A PLATFORM_DESK claim needs a row to be read, or "the admin reads it" is
    // vacuously false. The funnel row an anonymous buyer would have written:
    expect(
      Object.keys(PLATFORM_DESK).filter((t) => !tables.includes(t)),
      "PLATFORM_DESK excuses a table that no longer holds a table-wide SELECT grant: remove the entry"
    ).toEqual([])
    await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query(
        `insert into public.checkout_requests (office_name, contact_name, email, plan_cycle, units)
         values ('Ladder Probe Office', 'Probe', 'probe@ladder.test', 'monthly', 5)`
      )
    )

    const undiscriminating: string[] = []
    for (const table of tables) {
      // Sequential, and it has to be: asRole() opens a transaction on the one
      // PGlite connection, so two of them in flight at once interleave their
      // BEGIN and COMMIT and every actor reads with somebody else's claims.
      // org_settings has no `id` column, which is why this counts rather than
      // collecting ids — a table whose primary key is org_id would otherwise
      // read as "nobody can see it".
      const counts: Array<{ label: string; n: number }> = []
      for (const reader of office) {
        counts.push({ label: reader.label, n: await countVisible(reader.actor, table) })
      }
      const readers = counts.filter((c) => c.n > 0)
      const refused = counts.filter((c) => c.n === 0)

      if (PLATFORM_DESK[table] !== undefined) {
        // Lucent's own desk: the office cast must read NOTHING (an office
        // identity reading a buyer's contact details is the leak), and the
        // platform admin must actually get the row, or the policy is refusing
        // everybody and the wide grant is standing in for a rule.
        for (const reader of readers) {
          undiscriminating.push(
            `${table}: ${reader.label} reads ${reader.n} row(s) of Lucent's own desk`
          )
        }
        if ((await countVisible(platformReader.actor, table)) === 0) {
          undiscriminating.push(
            `${table}: not even the platform admin reads the seeded row, so the policy refuses everybody and the grant is the only rule`
          )
        }
        continue
      }

      if (readers.length === 0) undiscriminating.push(`${table}: nobody in the cast reads it`)
      if (refused.length === 0) undiscriminating.push(`${table}: every actor reads every row`)
    }
    expect(
      undiscriminating,
      "a table-wide SELECT grant is standing in front of a policy that refuses nobody, so the grant IS the rule. Name the columns, or narrow the policy."
    ).toEqual([])
  }, 180_000)

  it("hands anon nothing on any of them", async () => {
    const tables = await tableWideReadable()
    const anon = CAST.find((r) => r.label === "anon")!
    const leaked: string[] = []
    for (const table of tables) {
      if ((await countVisible(anon.actor, table)) > 0) leaked.push(table)
    }
    expect(leaked).toEqual([])
  }, 120_000)
})

/**
 * And the org-wide-ladder allow-list, the second of the two the auditor named.
 *
 * Its claim is that the fourteen tables on it are SHARED across every product
 * the office runs, so an org-wide credential is the right ladder for them. Four
 * of those tables carry a `product` column, which is the schema saying out loud
 * that some of their rows belong to ONE product — and that is the half a
 * name-based allow-list cannot see.
 */
describe("a row that names a product, against the reader's own products", () => {
  /**
   * The one table where reading another product's row is the feature. It is an
   * exception with a checkable claim attached, and the claim is checked below.
   */
  const PRODUCT_SWITCHER: Record<string, string> = {
    org_products:
      "§4's product switcher is on every screen, so every member reads which products the office has bought. What that row could disclose — billed_quantity, unit_rate_baisa, the billing cycle — is withheld from the member grant column by column and reached through public.org_product_billing, which is owner-gated. The column half is asserted below.",
  }

  const productTables = () =>
    catalogue<{ relname: string }>(
      `select c.relname
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         join pg_attribute a on a.attrelid = c.oid
                            and a.attname = 'product'
                            and not a.attisdropped
        where n.nspname = 'public' and c.relkind in ('r', 'p')
        order by 1`
    ).then((rows) => rows.map((r) => r.relname))

  const productsHeldBy = async (userId: string) => {
    const rows = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ product: string; role: string }>(
        "select product, role from public.user_product_roles where user_id = $1",
        [userId]
      )
    )
    return {
      products: new Set(rows.map((r) => r.product)),
      isOwner: rows.some((r) => r.role === "owner"),
    }
  }

  it("finds the product-scoped tables at all", async () => {
    const tables = await productTables()
    expect(tables.length).toBeGreaterThan(2)
    expect(tables).toContain("user_product_roles")
    expect(tables).toContain("invitations")
  })

  it("shows an office identity no row of a product they hold nothing on", async () => {
    /**
     * The org owner is the deliberate exception inside the rule rather than
     * beside it: §2 gives them full access and §7 makes them the recovery path
     * into a product whose whole team has been deleted, so they reach a product
     * they hold no row on BY DESIGN. Everybody else answers the product ladder.
     *
     * Lucent is out of scope here: app.has_support_session() is organisation-
     * scoped by construction and is the boundary platform-boundary.test.ts
     * asserts, not a product ladder.
     */
    const tables = (await productTables()).filter((t) => PRODUCT_SWITCHER[t] === undefined)
    const office = CAST.filter((r) => !r.platform && (r.actor as { userId?: string }).userId)

    const leaks: string[] = []
    for (const table of tables) {
      for (const reader of office) {
        const userId = (reader.actor as { userId: string }).userId
        const held = await productsHeldBy(userId)
        if (held.isOwner) continue
        let rows: Array<{ product: string | null; user_id?: string }> = []
        try {
          rows = await asRole(world.db, reader.actor as never, (tx) =>
            tx.query<{ product: string | null; user_id?: string }>(
              `select product${table === "user_product_roles" ? ", user_id" : ""}
                 from public.${table}`
            )
          )
        } catch {
          continue
        }
        for (const row of rows) {
          if (row.product === null) continue
          if (held.products.has(row.product)) continue
          // A role row is visible to its own subject whatever it says: that is
          // user_product_roles_self_select, and seeing your own grant is not a
          // cross-product read.
          if (table === "user_product_roles" && row.user_id === userId) continue
          leaks.push(`${table}: ${reader.label} reads a '${row.product}' row`)
        }
      }
    }
    expect(
      [...new Set(leaks)],
      "a row that names a product is readable by somebody holding no role on that product, which is the cross-product escalation §4 forbids"
    ).toEqual([])
  }, 180_000)

  it("earns the product-switcher exception with the column grant it rests on", async () => {
    for (const [table, why] of Object.entries(PRODUCT_SWITCHER)) {
      expect(why.length, `${table} is excused with no reason`).toBeGreaterThan(60)
      const readable = await catalogue<{ attname: string }>(
        `select a.attname
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
          where n.nspname = 'public' and c.relname = $1
            and has_column_privilege('authenticated', c.oid, a.attnum, 'select')
          order by 1`,
        [table]
      ).then((rows) => rows.map((r) => r.attname))
      expect(readable.length, `${table} is allow-listed and readable by nobody`).toBeGreaterThan(0)
      expect(
        readable.filter((c) => /^(billed_quantity|unit_rate_baisa|billing_cycle)$/.test(c)),
        `${table} now hands every member Lucent's commercial terms, and the exception rested on it not doing that`
      ).toEqual([])
    }
  })
})

/**
 * Finally, the same claim from the other end, because the two suites that
 * excused audit_log are catalogue suites and cannot run a query as anybody: the
 * function the allow-lists name has to be the one the policy actually calls, and
 * it has to be called with the WITNESSED ROW rather than with the entity_type
 * alone. Passing only the type is what made the drift possible — a ladder that
 * cannot see which invitation or which product it is deciding about can only
 * restate the base table's rule from memory.
 */
describe("the gate the allow-lists name", () => {
  it("is live on audit_log and is handed the row it is deciding about", async () => {
    const [policy] = await catalogue<{ expr: string }>(
      `select coalesce(pg_get_expr(p.polqual, p.polrelid), '') as expr
         from pg_policy p
         join pg_class c on c.oid = p.polrelid
        where c.oid = 'public.audit_log'::regclass and p.polname = 'audit_log_manager_select'`
    )
    expect(policy, "audit_log_manager_select is gone and both allow-lists still name it").toBeDefined()
    expect(policy.expr).toMatch(/can_read_audit_entity\(/)
    expect(
      policy.expr,
      "app.can_read_audit_entity() is called with the entity_type alone again, so it cannot consult the base table's own helper on the row it is deciding about (R6-1, R6-3)"
    ).toMatch(/can_read_audit_entity\([^)]*(after_json|before_json)/)

    const [fn] = await catalogue<{ prosrc: string }>(
      `select p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app' and p.proname = 'can_read_audit_entity'`
    )
    // The row-dependent branches delegate rather than restate: these are the
    // base tables' own helpers, named on their own tables' SELECT policies.
    expect(fn.prosrc).toMatch(/can_reach_invitation\(/)
    expect(fn.prosrc).toMatch(/can_read_product_roles\(/)
  })

  it("is the same helper the base tables' own SELECT policies call", async () => {
    // The drift R6-1 was: two spellings of one rule. This asserts they are one
    // spelling — the helper named in the audit map is named on the base table.
    const [fn] = await catalogue<{ prosrc: string }>(
      `select p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app' and p.proname = 'can_read_audit_entity'`
    )
    const delegated: Array<[string, string]> = [
      ["invitations", "can_reach_invitation"],
      ["user_product_roles", "can_read_product_roles"],
    ]
    for (const [table, helper] of delegated) {
      expect(fn.prosrc, `the audit map no longer delegates ${table}`).toContain(helper)
      const policies = await catalogue<{ polname: string }>(
        `select p.polname from pg_policy p
          where p.polrelid = ('public.' || $1)::regclass
            and p.polcmd in ('r', '*')
            and coalesce(pg_get_expr(p.polqual, p.polrelid), '') ~ $2`,
        [table, helper]
      )
      expect(
        policies.length,
        `${table}'s audit rows are gated on app.${helper}() and the table's own SELECT policy no longer calls it: the two have drifted apart again`
      ).toBeGreaterThan(0)
    }
  })
})

/**
 * A last guard on the harness itself: this whole file is worthless if the
 * fixture's actors are not the actors they are labelled as. One assertion each,
 * against the ladder functions, so a fixture edit that quietly demotes somebody
 * fails here rather than turning a real leak into a passing subset.
 */
describe("the cast", () => {
  it("is who it says it is", async () => {
    const answers = async (actor: Record<string, unknown>, sql: string) => {
      const [row] = await asRole(world.db, actor as never, (tx) =>
        tx.query<{ v: boolean }>(sql)
      )
      return row.v
    }

    const byLabel = (label: string) => CAST.find((r) => r.label === label)!.actor

    expect(await answers(byLabel("the org owner"), "select app.has_org_role('owner') as v")).toBe(true)
    expect(
      await answers(byLabel("a property manager"), "select app.has_product_role('property', 'manager') as v")
    ).toBe(true)
    expect(
      await answers(byLabel("a property manager"), "select app.has_org_role('owner') as v")
    ).toBe(false)
    expect(
      await answers(byLabel("a property staff member"), "select app.has_product_role('property', 'manager') as v")
    ).toBe(false)
    expect(
      await answers(
        byLabel("a manager of an unrelated product (daycare)"),
        "select app.has_product_role('daycare', 'manager') as v"
      )
    ).toBe(true)
    expect(
      await answers(
        byLabel("a manager of an unrelated product (daycare)"),
        "select app.has_product_role('property', 'staff') as v"
      )
    ).toBe(false)
    expect(
      await answers(
        byLabel("a role on a product the office never bought (gym)"),
        "select app.has_org_role('staff') as v"
      ),
      "the gym ghost ranks as something, so cross-product.test.ts and this file are both testing a different actor than they say"
    ).toBe(false)
    expect(
      await answers(byLabel("a newcomer holding no product role at all"), "select app.max_org_role() is null as v")
    ).toBe(true)
    expect(
      await answers(byLabel("a landlord"), "select exists (select 1 from app.owner_ids_for_current_user()) as v")
    ).toBe(true)
    expect(
      await answers(byLabel("a tenant"), "select exists (select 1 from app.tenant_ids_for_current_user()) as v")
    ).toBe(true)
    expect(
      await answers(
        byLabel("Lucent support, holding an open support session"),
        `select app.is_platform_admin() as v`
      )
    ).toBe(true)
    expect(
      await asRole(world.db, byLabel("Lucent support, holding an open support session") as never, (tx) =>
        tx.query<{ v: boolean }>("select app.has_support_session($1) as v", [world.a.id])
      ).then((r) => r[0].v)
    ).toBe(true)
    expect(
      await asRole(world.db, byLabel("Lucent support with nothing logged") as never, (tx) =>
        tx.query<{ v: boolean }>("select app.has_support_session($1) as v", [world.a.id])
      ).then((r) => r[0].v),
      "the unlogged admin has acquired a session, so the platform half of the invariant is comparing one actor with itself"
    ).toBe(false)
  }, 120_000)
})
