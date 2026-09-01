import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { addSecondProduct, createWorld, type CrossProductActors, type World } from "./world"

/**
 * One regression per round-four finding, each written to fail against the
 * behaviour that shipped before the fix rather than to describe the fix.
 *
 * The numbering is the fix report's, restated here because a finding id that
 * lives only in a conversation is a finding id nobody can check:
 *
 *   R4-1   audit_log_platform_select read customer records with no support
 *          session, after the round-3 triggers made audit_log a verbatim copy
 *          of contracts, cheques, payments and expenses.
 *   R4-2   owners.portal_user_id and tenants.portal_user_id sat in a table-wide
 *          write grant: office staff made themselves the landlord.
 *   R4-3   invitations answered the ORG-WIDE ladder, so a daycare manager
 *          minted, read and revoked a PROPERTY portal invitation.
 *   R4-4   the numbering counters sat in the org_settings write grant, and the
 *          prefix guard did not scan for numbers an import had already issued.
 *   R4-5   users_manager_update answered the org-wide ladder: a daycare manager
 *          edited the property team's identities.
 *   R4-6   the trigger-maintained counters (total_units, vacant_units,
 *          balance_baisa) were client-writable.
 *   R4-7   the nine *_internal views restated the org scope and the ladder and
 *          dropped `deleted_at is null`.
 *   R4-8   user_product_roles_manager_select answered the org-wide ladder: a
 *          daycare manager read the property roster.
 *   R4-9   the app helpers that take an organisation id answered truthfully
 *          about an organisation the caller does not hold.
 *   R4-10  users.id and org_id sat in the users write grant: a colleague could
 *          be repointed at another auth identity, or moved between offices.
 *   R4-11  org_settings answered the org-wide manager ladder.
 *   R4-12  the attribution installer was hand-kept and had drifted past
 *          payment_gateway_connections.created_by, and payment_webhook_events
 *          was readable by any org-wide manager.
 *
 * ── how a denial is asserted here, and why it matters ───────────────────────
 *
 * RETURNING re-applies the SELECT policy, so an INSERT that RLS ALLOWS still
 * reports a policy violation when the new row is not selectable by the actor.
 * Three rounds of auditing were fooled by that. Every denial below is asserted
 * without RETURNING, and the resulting state is then read back under
 * service_role. An UPDATE whose USING clause fails is not an error at all — it
 * matches nothing and commits — so those are asserted as "the row did not
 * change", never as "the statement raised".
 *
 * Every denial is paired with a control on the same statement by an actor who
 * SHOULD pass it. A denial with no control is indistinguishable from a query
 * that was broken in some unrelated way.
 */

let world: World
let cast: CrossProductActors

const portalInvitationId = randomUUID()

beforeAll(async () => {
  world = await createWorld()
  cast = await addSecondProduct(world)

  await asRole(world.db, { role: "service_role" }, async (tx) => {
    // The invitation R4-3 is about. The base fixture only carries an office
    // ('staff') invitation, and an office invitation is a different question —
    // see the documented residual gap at the foot of the R4-3 block.
    await tx.query(
      `insert into public.invitations
         (id, org_id, email, role, linked_entity_id, token_hash, expires_at, invited_by)
       values ($1, $2, 'landlord@orga.test', 'owner_portal', $3, 'token-hash-orga-portal',
               now() + interval '14 days', $4)`,
      [portalInvitationId, world.a.id, world.a.landlord.entityId, world.a.owner.authId]
    )
  })
}, 180_000)

afterAll(async () => {
  await world.db.close()
})

const owner = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const manager = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const staff = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const daycareManager = () => ({
  userId: cast.daycareManager.authId,
  email: cast.daycareManager.email,
})
const ghostOwner = () => ({ userId: cast.ghostOwner.authId, email: cast.ghostOwner.email })
const newcomer = () => ({ userId: cast.newcomer.authId, email: cast.newcomer.email })
const foreignTenant = () => ({ userId: world.b.tenant.authId, email: world.b.tenant.email })
const homeTenant = () => ({ userId: world.a.tenant.authId, email: world.a.tenant.email })
const platformAdmin = () => ({
  userId: world.platformAdmin.authId,
  email: world.platformAdmin.email,
  claims: { app_metadata: { lucent_platform_admin: true } },
})

/** The only honest way to read state back after a denial. */
const asService = <T>(run: (tx: {
  query: <R = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<R[]>
}) => Promise<T>) => asRole(world.db, { role: "service_role" }, run)

const scalar = async <T>(sql: string, params: unknown[] = []): Promise<T> => {
  const rows = await asService((tx) => tx.query<{ v: T }>(sql, params))
  return rows[0]?.v as T
}

const n = (value: unknown) => Number(value)

// ═══════════════════════════════════════════════════════════════════════════
// R4-1 — the gate cannot stand outside the thing it gates
// ═══════════════════════════════════════════════════════════════════════════

describe("R4-1: a platform admin reading the audit log", () => {
  beforeAll(async () => {
    // The round-3 triggers copy the whole row into before_json/after_json, so
    // this one edit puts a verbatim copy of a customer's contract — rent,
    // deposit, dates — into audit_log under entity_type 'contracts'.
    await asRole(world.db, manager(), (tx) =>
      tx.query("update public.contracts set notes = 'r4-1 witness' where id = $1", [
        world.a.contractId,
      ])
    )
  })

  const auditRows = async (actor: Parameters<typeof asRole>[1], entityType: string) =>
    asRole(world.db, actor, (tx) =>
      tx.query<{ id: string }>(
        "select id from public.audit_log where entity_type = $1 and org_id = $2",
        [entityType, world.a.id]
      )
    )

  it("reads no copy of a customer row without opening a support session", async () => {
    // The copy exists — proved under service_role, so a zero below is a denial
    // rather than an empty table.
    expect(
      n(await scalar("select count(*) as v from public.audit_log where entity_type = 'contracts'"))
    ).toBeGreaterThan(0)

    expect(await auditRows(platformAdmin(), "contracts")).toHaveLength(0)

    // And the log agrees that nobody looked, which is the second half of the
    // finding: the old policy left a customer with a trail saying no access
    // happened while 25 rows across three offices had been read.
    expect(
      n(
        await scalar(
          `select count(*) as v from public.audit_log
            where action = 'platform_support_session_started' and org_id = $1`,
          [world.a.id]
        )
      )
    ).toBe(0)
  })

  it("reads it once the session is open, which is what makes the zero above a denial", async () => {
    await asRole(world.db, platformAdmin(), (tx) =>
      tx.query("select app.begin_support_session($1, $2)", [
        world.a.id,
        "customer reported a wrong contract balance",
      ])
    )

    expect((await auditRows(platformAdmin(), "contracts")).length).toBeGreaterThan(0)
  })

  it("still sees a platform action, which names no table and copies no row", async () => {
    // cross-product.test.ts already pins the unregistered-entity case; this is
    // the other side of the same catalogue test — 'organization' is not a table
    // in public either, and it is Lucent's own record of what Lucent did.
    expect(await scalar<boolean>("select app.audit_row_is_customer_data('organization') as v")).toBe(
      false
    )
    expect(await scalar<boolean>("select app.audit_row_is_customer_data('contracts') as v")).toBe(
      true
    )
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R4-2 — portal membership is not a column a client writes
// ═══════════════════════════════════════════════════════════════════════════

describe("R4-2: portal_user_id", () => {
  it("cannot be seized by office staff on owners, so the landlord is not evicted", async () => {
    const before = await scalar<string>(
      "select portal_user_id as v from public.owners where id = $1",
      [world.a.landlord.entityId]
    )
    expect(before).toBe(world.a.landlord.authId)

    for (const actor of [staff(), manager(), owner()]) {
      const message = await expectDenied(
        world.db,
        actor,
        "update public.owners set portal_user_id = $1 where id = $2",
        [actor.userId, world.a.landlord.entityId]
      )
      expect(message, "a client token wrote owners.portal_user_id").toMatch(/permission denied/i)
    }

    expect(
      await scalar<string>("select portal_user_id as v from public.owners where id = $1", [
        world.a.landlord.entityId,
      ])
    ).toBe(world.a.landlord.authId)
  })

  it("cannot be seized on tenants either, which hands over a tenancy the same way", async () => {
    for (const actor of [staff(), manager(), owner()]) {
      const message = await expectDenied(
        world.db,
        actor,
        "update public.tenants set portal_user_id = $1 where id = $2",
        [actor.userId, world.a.tenant.entityId]
      )
      expect(message, "a client token wrote tenants.portal_user_id").toMatch(/permission denied/i)
    }

    expect(
      await scalar<string>("select portal_user_id as v from public.tenants where id = $1", [
        world.a.tenant.entityId,
      ])
    ).toBe(world.a.tenant.authId)
  })

  it("cannot be smuggled in at insert time on a brand new owner", async () => {
    const message = await expectDenied(
      world.db,
      staff(),
      `insert into public.owners (org_id, name_en, name_ar, phone, portal_user_id)
       values ($1, 'Planted Landlord', 'مالك مزروع', '+968 9900 7777', $2)`,
      [world.a.id, world.a.staff.authId]
    )
    expect(message).toMatch(/permission denied/i)

    expect(
      n(
        await scalar(
          "select count(*) as v from public.owners where portal_user_id = $1",
          [world.a.staff.authId]
        )
      )
    ).toBe(0)
  })

  it("is still readable, because the office needs to know who has signed in", async () => {
    const [row] = await asRole(world.db, manager(), (tx) =>
      tx.query<{ portal_user_id: string }>(
        "select portal_user_id from public.owners where id = $1",
        [world.a.landlord.entityId]
      )
    )
    expect(row.portal_user_id).toBe(world.a.landlord.authId)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R4-3 — a portal invitation answers the product ladder
// ═══════════════════════════════════════════════════════════════════════════

describe("R4-3: a daycare manager and a property portal invitation", () => {
  const portalInvitations = (actor: Parameters<typeof asRole>[1]) =>
    asRole(world.db, actor, (tx) =>
      tx.query<{ id: string }>(
        "select id from public.invitations where org_id = $1 and role in ('owner_portal', 'tenant_portal')",
        [world.a.id]
      )
    )

  it("cannot read it, which is how the landlord worth pointing at is found", async () => {
    // The row is there — under service_role — so the zero is a denial.
    expect(
      n(await scalar("select count(*) as v from public.invitations where id = $1", [portalInvitationId]))
    ).toBe(1)

    expect(await portalInvitations(daycareManager())).toHaveLength(0)
    expect(await portalInvitations(ghostOwner())).toHaveLength(0)
    expect(await portalInvitations(newcomer())).toHaveLength(0)

    // The control: the people who run the property business do read it.
    expect(await portalInvitations(manager())).toHaveLength(1)
    expect(await portalInvitations(owner())).toHaveLength(1)
  })

  it("cannot mint one pointing at a property landlord", async () => {
    // Two doors, and both are shut for DIFFERENT reasons, which is why both are
    // asserted. The direct INSERT dies at the GRANT — R5-1a took token_hash off
    // the client list and Postgres checks grants before policies, so the policy
    // never runs. Reading only that message would leave the impression that the
    // policy is what refused.
    const direct = await expectDenied(
      world.db,
      daycareManager(),
      `insert into public.invitations
         (org_id, email, role, linked_entity_id, token_hash, expires_at)
       values ($1, 'attacker@evil.test', 'owner_portal', $2, 'token-hash-forged-portal',
               now() + interval '7 days')`,
      [world.a.id, world.a.landlord.entityId]
    )
    expect(direct).toMatch(/permission denied/i)

    // The door that is left: public.create_invitation() is SECURITY DEFINER and
    // therefore evaluates no policy at all, so the ladder has to be re-checked
    // in its body. This is the assertion that R4-3 was always about.
    const minted = await expectDenied(
      world.db,
      daycareManager(),
      "select public.create_invitation('owner_portal', 'attacker@evil.test', null, $1)",
      [world.a.landlord.entityId]
    )
    expect(minted).toMatch(/you may not issue an? .* invitation here/i)

    expect(
      n(
        await scalar(
          "select count(*) as v from public.invitations where email = 'attacker@evil.test'"
        )
      )
    ).toBe(0)

    // The control on the same statement: a property manager may issue it.
    await asRole(world.db, manager(), (tx) =>
      tx.query(
        "select public.create_invitation('owner_portal', 'realheir@orga.test', null, $1)",
        [world.a.coLandlord!.entityId]
      )
    )
    expect(
      n(
        await scalar(
          "select count(*) as v from public.invitations where email = 'realheir@orga.test'"
        )
      )
    ).toBe(1)
  })

  it("cannot revoke the office's own portal invitation to replace it with theirs", async () => {
    // No RETURNING and no expectDenied: an UPDATE the USING clause rejects
    // matches nothing and commits cleanly. The proof is that nothing moved.
    await asRole(world.db, daycareManager(), (tx) =>
      tx.query("update public.invitations set revoked_at = now() where id = $1", [
        portalInvitationId,
      ])
    )
    expect(
      await scalar<string | null>("select revoked_at as v from public.invitations where id = $1", [
        portalInvitationId,
      ])
    ).toBeNull()

    // The control: the property manager can, so the null above is a denial.
    await asRole(world.db, manager(), (tx) =>
      tx.query("update public.invitations set revoked_at = now() where id = $1", [
        portalInvitationId,
      ])
    )
    expect(
      await scalar<string | null>("select revoked_at as v from public.invitations where id = $1", [
        portalInvitationId,
      ])
    ).not.toBeNull()
  })

  it("cannot walk an office invitation across into a portal one", async () => {
    // The USING clause sees a 'staff' row the daycare manager may reach, and
    // the WITH CHECK sees what it would become. Both are tested.
    await asRole(world.db, daycareManager(), (tx) =>
      tx.query(
        "update public.invitations set role = 'owner_portal', linked_entity_id = $1 where id = $2",
        [world.a.landlord.entityId, world.a.invitationId]
      )
    ).catch(() => undefined)

    expect(
      await scalar<string>("select role as v from public.invitations where id = $1", [
        world.a.invitationId,
      ])
    ).toBe("staff")
  })

  /**
   * The residual gap round 4 documented here, now CLOSED by R5-5 — and this test
   * is the one round 4 asked for: "closing it later fails here instead of
   * passing silently." It failed. This is what it was rewritten to.
   *
   * The old reasoning was that invitations carried no product column, so an
   * OFFICE invitation could only answer the org-wide ladder — joining the
   * organisation being org business under §4 and §7. The consequence, unstated
   * at the time and worse than the note claimed: a daycare manager could revoke
   * a property hire's invitation and repoint its email address, which is a
   * denial of onboarding and a redirect of whatever the app re-sends.
   *
   * 0003 now carries invitations.product and
   * app.can_reach_office_invitation() reads it: whoever manages that product, or
   * the org owner. An invitation naming NO product is the org owner's alone.
   */
  it("no longer reaches an OFFICE invitation about a product they do not run", async () => {
    const rows = await asRole(world.db, daycareManager(), (tx) =>
      tx.query<{ id: string }>(
        "select id from public.invitations where org_id = $1 and role in ('manager', 'staff')",
        [world.a.id]
      )
    )
    expect(rows).toHaveLength(0)

    // The row is there — under service_role — so the zero above is a denial and
    // not an empty table, and the two people it answers to still read it.
    expect(
      n(
        await scalar(
          "select count(*) as v from public.invitations where org_id = $1 and role in ('manager','staff')",
          [world.a.id]
        )
      )
    ).toBeGreaterThan(0)

    for (const actor of [manager(), owner()]) {
      const visible = await asRole(world.db, actor, (tx) =>
        tx.query<{ id: string }>(
          "select id from public.invitations where org_id = $1 and role in ('manager', 'staff')",
          [world.a.id]
        )
      )
      expect(visible.length).toBeGreaterThan(0)
    }
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R4-4 — the numbering counters, and the prefix that re-issues an import
// ═══════════════════════════════════════════════════════════════════════════

describe("R4-4: receipt and contract numbering", () => {
  it("keeps both counters off every client write grant", async () => {
    for (const column of ["receipt_next_number", "contract_next_number"]) {
      for (const actor of [owner(), manager(), staff()]) {
        const message = await expectDenied(
          world.db,
          actor,
          `update public.org_settings set ${column} = 1 where org_id = $1`,
          [world.a.id]
        )
        expect(message, `a client token wrote org_settings.${column}`).toMatch(
          /permission denied/i
        )
      }
    }

    // Not rewound, and not by the insert path either.
    const message = await expectDenied(
      world.db,
      owner(),
      `insert into public.org_settings (org_id, receipt_next_number) values ($1, 1)`,
      [world.b.id]
    )
    expect(message).toMatch(/permission denied/i)
  })

  it("refuses a prefix that re-issues numbers an import already wrote", async () => {
    // §8.14 step 2: an office arriving with years of paper receipts writes them
    // with the assign trigger suppressed, so numbers exist this counter never
    // issued. Adopting that prefix again re-issues them. Monotonicity alone
    // cannot catch this, which is why the prefix scan exists.
    const next = n(
      await scalar("select receipt_next_number as v from public.org_settings where org_id = $1", [
        world.a.id,
      ])
    )
    const legacy = `LEGACY-${String(next + 5).padStart(4, "0")}`

    await world.db.exec("alter table public.payments disable trigger payments_assign_receipt_number")
    try {
      await asService((tx) =>
        tx.query(
          `insert into public.payments
             (org_id, contract_id, amount_baisa, method, received_at, receipt_number)
           values ($1, $2, 50000, 'cash', now(), $3)`,
          [world.a.id, world.a.contractId, legacy]
        )
      )
    } finally {
      await world.db.exec("alter table public.payments enable trigger payments_assign_receipt_number")
    }

    const message = await expectDenied(
      world.db,
      owner(),
      "update public.org_settings set receipt_prefix = 'LEGACY-' where org_id = $1",
      [world.a.id]
    )
    expect(message).toMatch(/already given out/i)

    expect(
      await scalar<string>("select receipt_prefix as v from public.org_settings where org_id = $1", [
        world.a.id,
      ])
    ).toBe("ORGA-REC-")

    // The control: a prefix nothing has been issued under is accepted, so the
    // rejection above is the scan working rather than the ladder refusing.
    await asRole(world.db, owner(), (tx) =>
      tx.query("update public.org_settings set receipt_prefix = 'ORGA-R2-' where org_id = $1", [
        world.a.id,
      ])
    )
    expect(
      await scalar<string>("select receipt_prefix as v from public.org_settings where org_id = $1", [
        world.a.id,
      ])
    ).toBe("ORGA-R2-")
  })

  it("refuses a rewind from every role including service_role", async () => {
    const message = await expectDenied(
      world.db,
      { role: "service_role" },
      "update public.org_settings set receipt_next_number = 1 where org_id = $1",
      [world.a.id]
    )
    expect(message).toMatch(/only ever moves forward|moves forward/i)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R4-5 — who a manager may edit on the shared users row
// ═══════════════════════════════════════════════════════════════════════════

describe("R4-5: a daycare manager and the property team's identities", () => {
  it("cannot repoint the property staff member's password-reset address", async () => {
    await asRole(world.db, daycareManager(), (tx) =>
      tx.query("update public.users set email = 'attacker@evil.test' where id = $1", [
        world.a.staff.authId,
      ])
    )
    expect(
      await scalar<string>("select email as v from public.users where id = $1", [
        world.a.staff.authId,
      ])
    ).toBe(world.a.staff.email)
  })

  it("cannot lock the property manager out by deactivating them", async () => {
    await asRole(world.db, daycareManager(), (tx) =>
      tx.query("update public.users set is_active = false where id = $1", [
        world.a.manager.authId,
      ])
    )
    expect(
      await scalar<boolean>("select is_active as v from public.users where id = $1", [
        world.a.manager.authId,
      ])
    ).toBe(true)
  })

  it("cannot edit the colleague who holds no role at all", async () => {
    // The newcomer is nobody's to edit but the owner's, and they are exactly the
    // identity worth repointing because nobody would notice.
    await asRole(world.db, daycareManager(), (tx) =>
      tx.query("update public.users set email = 'attacker@evil.test' where id = $1", [
        cast.newcomer.authId,
      ])
    )
    expect(
      await scalar<string>("select email as v from public.users where id = $1", [
        cast.newcomer.authId,
      ])
    ).toBe(cast.newcomer.email)
  })

  it("CAN edit their own product's colleague, so the three denials are not vacuous", async () => {
    await asRole(world.db, daycareManager(), (tx) =>
      tx.query("update public.users set phone = '+968 9900 8888' where id = $1", [
        cast.daycareStaff.authId,
      ])
    )
    expect(
      await scalar<string>("select phone as v from public.users where id = $1", [
        cast.daycareStaff.authId,
      ])
    ).toBe("+968 9900 8888")
  })

  it("loses that reach the moment the colleague also works on property", async () => {
    // Every, not any: a person accountable to two products must not be locked
    // out of one by the manager of the other.
    await asService((tx) =>
      tx.query(
        "insert into public.user_product_roles (org_id, user_id, product, role) values ($1, $2, 'property', 'staff')",
        [world.a.id, cast.daycareStaff.authId]
      )
    )

    await asRole(world.db, daycareManager(), (tx) =>
      tx.query("update public.users set phone = '+968 9900 9999' where id = $1", [
        cast.daycareStaff.authId,
      ])
    )
    expect(
      await scalar<string>("select phone as v from public.users where id = $1", [
        cast.daycareStaff.authId,
      ])
    ).toBe("+968 9900 8888")
  })

  it("leaves the org owner the reach across all of it, because §2 gives them the recovery path", async () => {
    await asRole(world.db, owner(), (tx) =>
      tx.query("update public.users set phone = '+968 9900 1234' where id = $1", [
        cast.newcomer.authId,
      ])
    )
    expect(
      await scalar<string>("select phone as v from public.users where id = $1", [
        cast.newcomer.authId,
      ])
    ).toBe("+968 9900 1234")
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R4-6 — a figure the database computes is not an input
// ═══════════════════════════════════════════════════════════════════════════

describe("R4-6: the trigger-maintained counters", () => {
  const COUNTERS: readonly [string, string, string][] = [
    ["buildings", "total_units", "999"],
    ["buildings", "vacant_units", "0"],
    ["contracts", "balance_baisa", "0"],
  ]

  it("are on no client write grant, at any rung of the ladder", async () => {
    for (const [table, column, value] of COUNTERS) {
      const id = table === "buildings" ? world.a.buildingId : world.a.contractId
      for (const actor of [owner(), manager(), staff()]) {
        const message = await expectDenied(
          world.db,
          actor,
          `update public.${table} set ${column} = ${value} where id = $1`,
          [id]
        )
        expect(message, `a client token wrote ${table}.${column}`).toMatch(/permission denied/i)
      }
    }
  })

  it("cannot be seeded at insert time either", async () => {
    const message = await expectDenied(
      world.db,
      manager(),
      `insert into public.buildings (org_id, name_en, name_ar, governorate, total_units)
       values ($1, 'Ghost Tower', 'برج الشبح', 'Muscat', 999)`,
      [world.a.id]
    )
    expect(message).toMatch(/permission denied/i)
  })

  it("still count, which the security-definer change is what makes possible", async () => {
    // sync_building_unit_counts() is an AFTER trigger and issues its UPDATE as
    // the INVOKING role. Removing the column from the grant broke it until it
    // became security definer, so this runs as a client token with no write
    // grant on the column being maintained.
    const before = n(
      await scalar("select total_units as v from public.buildings where id = $1", [
        world.a.buildingId,
      ])
    )
    const vacantBefore = n(
      await scalar("select vacant_units as v from public.buildings where id = $1", [
        world.a.buildingId,
      ])
    )

    await asRole(world.db, staff(), (tx) =>
      tx.query(
        `insert into public.units
           (org_id, building_id, unit_number, floor, type, status, market_rent_baisa)
         values ($1, $2, '901', 9, 'apartment', 'vacant', 450000)`,
        [world.a.id, world.a.buildingId]
      )
    )

    expect(
      n(
        await scalar("select total_units as v from public.buildings where id = $1", [
          world.a.buildingId,
        ])
      )
    ).toBe(before + 1)
    expect(
      n(
        await scalar("select vacant_units as v from public.buildings where id = $1", [
          world.a.buildingId,
        ])
      )
    ).toBe(vacantBefore + 1)
  })

  it("keeps the contract balance in step with the ledger under the same conditions", async () => {
    const before = n(
      await scalar("select balance_baisa as v from public.contracts where id = $1", [
        world.a.contractId,
      ])
    )

    await asRole(world.db, staff(), (tx) =>
      tx.query(
        `insert into public.rent_charges
           (org_id, contract_id, due_date, period_start, period_end, amount_baisa, status)
         values ($1, $2, current_date, current_date, current_date + 30, 250000, 'due')`,
        [world.a.id, world.a.contractId]
      )
    )

    expect(
      n(
        await scalar("select balance_baisa as v from public.contracts where id = $1", [
          world.a.contractId,
        ])
      )
    ).toBe(before + 250_000)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R4-7 — a view that skips the base table's filters has no filters
// ═══════════════════════════════════════════════════════════════════════════

describe("R4-7: the *_internal views and a removed row", () => {
  const gone: Record<string, string> = {}

  beforeAll(async () => {
    const ids = {
      building: randomUUID(),
      unit: randomUUID(),
      ownerRow: randomUUID(),
      tenantRow: randomUUID(),
      contract: randomUUID(),
      rentCharge: randomUUID(),
      payment: randomUUID(),
      utilityBill: randomUUID(),
    }

    await asService(async (tx) => {
      await tx.query(
        `insert into public.buildings (id, org_id, name_en, name_ar, governorate, notes)
         values ($1, $2, 'Removed Tower', 'برج محذوف', 'Muscat', 'INTERNAL: removed, do not re-list')`,
        [ids.building, world.a.id]
      )
      await tx.query(
        `insert into public.units
           (id, org_id, building_id, unit_number, floor, type, status, market_rent_baisa,
            notes, electricity_account, water_account)
         values ($1, $2, $3, 'R01', 0, 'apartment', 'vacant', 100000,
                 'INTERNAL: removed unit', 'MZ-ELEC-DEAD', 'PAEW-DEAD')`,
        [ids.unit, world.a.id, ids.building]
      )
      await tx.query(
        `insert into public.owners (id, org_id, name_en, name_ar, phone, notes)
         values ($1, $2, 'Removed Landlord', 'مالك محذوف', '+968 9900 6001', 'INTERNAL: removed owner')`,
        [ids.ownerRow, world.a.id]
      )
      await tx.query(
        `insert into public.tenants (id, org_id, name_en, name_ar, phone, notes)
         values ($1, $2, 'Removed Tenant', 'مستأجر محذوف', '+968 9900 6002', 'INTERNAL: removed tenant')`,
        [ids.tenantRow, world.a.id]
      )
      await tx.query(
        `insert into public.contracts
           (id, org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
            payment_frequency, deposit_baisa, status, notes)
         values ($1, $2, $3, $4, current_date - 60, current_date + 300, 100000,
                 'monthly', 100000, 'active', 'INTERNAL: removed contract')`,
        [ids.contract, world.a.id, ids.unit, ids.tenantRow]
      )
      await tx.query(
        `insert into public.rent_charges
           (id, org_id, contract_id, due_date, period_start, period_end, amount_baisa, status, notes)
         values ($1, $2, $3, current_date, current_date, current_date + 30, 100000, 'due',
                 'INTERNAL: removed charge')`,
        [ids.rentCharge, world.a.id, ids.contract]
      )
      await tx.query(
        `insert into public.payments
           (id, org_id, contract_id, amount_baisa, method, received_at, notes)
         values ($1, $2, $3, 100000, 'cash', now(), 'INTERNAL: removed payment')`,
        [ids.payment, world.a.id, ids.contract]
      )
      await tx.query(
        `insert into public.utility_bills
           (id, org_id, unit_id, type, period_start, period_end, amount_baisa, status, notes)
         values ($1, $2, $3, 'water', current_date - 30, current_date, 5000, 'unpaid',
                 'INTERNAL: removed bill')`,
        [ids.utilityBill, world.a.id, ids.unit]
      )

      // Removed by the office, which is a decision above staff level (§7, §2).
      for (const [table, id] of [
        ["rent_charges", ids.rentCharge],
        ["payments", ids.payment],
        ["utility_bills", ids.utilityBill],
        ["contracts", ids.contract],
        ["units", ids.unit],
        ["buildings", ids.building],
        ["owners", ids.ownerRow],
        ["tenants", ids.tenantRow],
      ] as const) {
        await tx.query(`update public.${table} set deleted_at = now() where id = $1`, [id])
      }
    })

    Object.assign(gone, {
      buildings: ids.building,
      units: ids.unit,
      owners: ids.ownerRow,
      tenants: ids.tenantRow,
      contracts: ids.contract,
      rent_charges: ids.rentCharge,
      payments: ids.payment,
      utility_bills: ids.utilityBill,
    })
  }, 60_000)

  it("hides a removed row's private commentary from staff on every one of them", async () => {
    for (const [table, id] of Object.entries(gone)) {
      const rows = await asRole(world.db, staff(), (tx) =>
        tx.query<{ id: string }>(`select id from public.${table}_internal where id = $1`, [id])
      )
      expect(rows, `${table}_internal handed a removed row to staff`).toHaveLength(0)

      // The same row on the base table is hidden from staff too — the view is
      // supposed to mirror the policy, not to be more generous than it.
      const base = await asRole(world.db, staff(), (tx) =>
        tx.query<{ id: string }>(`select id from public.${table} where id = $1`, [id])
      )
      expect(base, `${table} handed a removed row to staff`).toHaveLength(0)
    }
  })

  it("shows it to a manager, exactly as the base policy does", async () => {
    for (const [table, id] of Object.entries(gone)) {
      const rows = await asRole(world.db, manager(), (tx) =>
        tx.query<{ id: string }>(`select id from public.${table}_internal where id = $1`, [id])
      )
      expect(rows, `${table}_internal hid a removed row from a manager`).toHaveLength(1)
    }
  })

  it("still shows staff a live row's notes, so the zeros above are the filter working", async () => {
    const rows = await asRole(world.db, staff(), (tx) =>
      tx.query<{ notes: string }>("select notes from public.buildings_internal where id = $1", [
        world.a.buildingId,
      ])
    )
    expect(rows).toHaveLength(1)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R4-8 — reading who holds a product is managing that product
// ═══════════════════════════════════════════════════════════════════════════

describe("R4-8: the product roster", () => {
  const rolesFor = (actor: Parameters<typeof asRole>[1], product: string) =>
    asRole(world.db, actor, (tx) =>
      tx.query<{ user_id: string; role: string }>(
        "select user_id, role from public.user_product_roles where org_id = $1 and product = $2 and user_id <> $3",
        [world.a.id, product, actor.userId]
      )
    )

  it("does not show a daycare manager who runs the property business", async () => {
    // Non-empty under service_role, so the zero is a denial.
    expect(
      n(
        await scalar(
          "select count(*) as v from public.user_product_roles where org_id = $1 and product = 'property'",
          [world.a.id]
        )
      )
    ).toBeGreaterThan(0)

    expect(await rolesFor(daycareManager(), "property")).toHaveLength(0)
    expect(await rolesFor(ghostOwner(), "property")).toHaveLength(0)
    expect(await rolesFor(newcomer(), "property")).toHaveLength(0)
  })

  it("shows them their own product, and the property manager theirs", async () => {
    expect((await rolesFor(daycareManager(), "daycare")).length).toBeGreaterThan(0)
    expect((await rolesFor(manager(), "property")).length).toBeGreaterThan(0)
  })

  it("never hides anybody from their own row", async () => {
    const [own] = await asRole(world.db, ghostOwner(), (tx) =>
      tx.query<{ product: string; role: string }>(
        "select product, role from public.user_product_roles where user_id = $1",
        [cast.ghostOwner.authId]
      )
    )
    expect(own).toEqual({ product: "gym", role: "owner" })
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R4-9 — the helpers that take an organisation id
// ═══════════════════════════════════════════════════════════════════════════

describe("R4-9: an org-id argument is not a licence to answer about it", () => {
  it("tells a portal user of another office nothing, and says so in two-valued logic", async () => {
    // The old defect was NULL, not true: app.current_org_id() is NULL for a
    // portal user, `p_org_id = NULL` is NULL, `NULL or false` is NULL, and
    // `if not <null>` in the plpgsql caller did not branch. toBe(false) fails
    // on a null, which is the point of asserting the value rather than falsiness.
    const [row] = await asRole(world.db, foreignTenant(), (tx) =>
      tx.query<{ holds: boolean; entity: boolean; writable: boolean }>(
        `select app.caller_holds_org($1)                        as holds,
                app.row_entity_in_org('tenant', $2, $1)         as entity,
                app.portal_product_is_writable($1, 'property')  as writable`,
        [world.a.id, world.a.tenant.entityId]
      )
    )
    expect(row.holds).toBe(false)
    expect(row.entity).toBe(false)
    expect(row.writable).toBe(false)
  })

  it("answers about the organisation the caller does hold, which is what makes those falses real", async () => {
    const [row] = await asRole(world.db, homeTenant(), (tx) =>
      tx.query<{ holds: boolean; entity: boolean; writable: boolean }>(
        `select app.caller_holds_org($1)                        as holds,
                app.row_entity_in_org('tenant', $2, $1)         as entity,
                app.portal_product_is_writable($1, 'property')  as writable`,
        [world.a.id, world.a.tenant.entityId]
      )
    )
    expect(row.holds).toBe(true)
    expect(row.entity).toBe(true)
    expect(row.writable).toBe(true)
  })

  it("tells a staff member of another office nothing either", async () => {
    const [row] = await asRole(world.db, manager(), (tx) =>
      tx.query<{ holds: boolean; entity: boolean }>(
        `select app.caller_holds_org($1)                as holds,
                app.row_entity_in_org('tenant', $2, $1) as entity`,
        [world.b.id, world.b.tenant.entityId]
      )
    )
    expect(row.holds).toBe(false)
    expect(row.entity).toBe(false)
  })

  it("keeps the support-session oracle to platform admins", async () => {
    // has_support_session takes an org id and is executable by every client
    // token, so its own gate has to be the platform-admin test.
    const [row] = await asRole(world.db, manager(), (tx) =>
      tx.query<{ v: boolean }>("select app.has_support_session($1) as v", [world.a.id])
    )
    expect(row.v).toBe(false)
  })

  it("refuses to open a session for a caller who is not a platform admin", async () => {
    const message = await expectDenied(
      world.db,
      manager(),
      "select app.begin_support_session($1, 'curiosity')",
      [world.b.id]
    )
    expect(message).toMatch(/platform admin/i)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R4-10 — identity is not a column anybody rewrites
// ═══════════════════════════════════════════════════════════════════════════

describe("R4-10: users.id and org_id", () => {
  it("cannot repoint a colleague at another auth identity", async () => {
    const message = await expectDenied(
      world.db,
      owner(),
      "update public.users set id = $1 where id = $2",
      [world.platformAdmin.authId, cast.newcomer.authId]
    )
    expect(message).toMatch(/permission denied/i)

    expect(
      n(await scalar("select count(*) as v from public.users where id = $1", [cast.newcomer.authId]))
    ).toBe(1)
  })

  it("cannot move a colleague between organisations", async () => {
    const message = await expectDenied(
      world.db,
      owner(),
      "update public.users set org_id = $1 where id = $2",
      [world.b.id, world.a.staff.authId]
    )
    expect(message).toMatch(/permission denied/i)

    expect(
      await scalar<string>("select org_id as v from public.users where id = $1", [
        world.a.staff.authId,
      ])
    ).toBe(world.a.id)
  })

  it("cannot move a role row between organisations either", async () => {
    const message = await expectDenied(
      world.db,
      owner(),
      "update public.user_product_roles set org_id = $1 where user_id = $2",
      [world.b.id, world.a.staff.authId]
    )
    expect(message).toMatch(/permission denied/i)
  })

  it("still lets the owner edit the columns a person genuinely authors", async () => {
    await asRole(world.db, owner(), (tx) =>
      tx.query("update public.users set name = 'Rahul M Menon' where id = $1", [
        world.a.staff.authId,
      ])
    )
    expect(
      await scalar<string>("select name as v from public.users where id = $1", [
        world.a.staff.authId,
      ])
    ).toBe("Rahul M Menon")
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R4-11 — numbering, branding and billing belong to the org owner
// ═══════════════════════════════════════════════════════════════════════════

describe("R4-11: org_settings", () => {
  const attempt = async (actor: Parameters<typeof asRole>[1], prefix: string) => {
    await asRole(world.db, actor, (tx) =>
      tx.query("update public.org_settings set receipt_prefix = $1 where org_id = $2", [
        prefix,
        world.a.id,
      ])
    ).catch(() => undefined)
    return scalar<string>("select receipt_prefix as v from public.org_settings where org_id = $1", [
      world.a.id,
    ])
  }

  it("is not rewritten by a daycare manager, which is the LIVE variant of this hole", async () => {
    // The round-3 suite tested only the ghost-owner variant — a role on a
    // product the office never bought, which has no ladder at all and would
    // have been refused either way. The daycare manager is a real org-wide
    // manager of a product the office really runs, and they were the exploit.
    expect(await attempt(daycareManager(), "FAKE-")).toBe("ORGA-R2-")
  })

  it("is not rewritten by a role on a product the office never bought", async () => {
    expect(await attempt(ghostOwner(), "FAKE-")).toBe("ORGA-R2-")
  })

  it("is not rewritten by the PROPERTY manager either: this is owner-only", async () => {
    expect(await attempt(manager(), "FAKE-")).toBe("ORGA-R2-")
  })

  it("is not readable at all by a colleague holding no role on any live product", async () => {
    for (const actor of [newcomer(), ghostOwner()]) {
      const rows = await asRole(world.db, actor, (tx) =>
        tx.query<{ org_id: string }>("select org_id from public.org_settings where org_id = $1", [
          world.a.id,
        ])
      )
      expect(rows).toHaveLength(0)
    }

    // The control: a property staff member does read it.
    expect(
      await asRole(world.db, staff(), (tx) =>
        tx.query("select org_id from public.org_settings where org_id = $1", [world.a.id])
      )
    ).toHaveLength(1)
  })

  it("IS rewritten by the org owner, so the three refusals above are the ladder", async () => {
    expect(await attempt(owner(), "ORGA-R3-")).toBe("ORGA-R3-")
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R4-12 — attribution, and the gateway surface
// ═══════════════════════════════════════════════════════════════════════════

describe("R4-12: the merchant account and its webhook trail", () => {
  it("carries the attribution trigger the hand-kept installer had drifted past", async () => {
    const rows = await asService((tx) =>
      tx.query<{ tgname: string }>(
        `select tg.tgname
           from pg_trigger tg
           join pg_class c on c.oid = tg.tgrelid
          where c.relname = 'payment_gateway_connections'
            and not tg.tgisinternal
            and tg.tgname = 'payment_gateway_connections_stamp_created_by'`
      )
    )
    expect(rows, "payment_gateway_connections.created_by takes any author the caller names").toHaveLength(1)
  })

  it("lets no client token name who connected the office's merchant account", async () => {
    for (const actor of [owner(), manager(), staff()]) {
      const message = await expectDenied(
        world.db,
        actor,
        "update public.payment_gateway_connections set created_by = $1 where id = $2",
        [actor.userId, world.a.gatewayId]
      )
      expect(message).toMatch(/permission denied/i)
    }

    expect(
      await scalar<string>(
        "select created_by as v from public.payment_gateway_connections where id = $1",
        [world.a.gatewayId]
      )
    ).toBe(world.a.owner.authId)

    // The control on the same row: the three columns the office really does own.
    await asRole(world.db, owner(), (tx) =>
      tx.query(
        "update public.payment_gateway_connections set display_name = 'Thawani (live)' where id = $1",
        [world.a.gatewayId]
      )
    )
    expect(
      await scalar<string>(
        "select display_name as v from public.payment_gateway_connections where id = $1",
        [world.a.gatewayId]
      )
    ).toBe("Thawani (live)")
  })

  it("keeps the raw gateway payload to the org owner", async () => {
    // payload_json cannot be withheld at the grant — a column-level SELECT
    // grant would remove the table-level privilege grant-surface.test.ts asserts
    // on this table — so the whole row moves up to the owner instead.
    expect(
      n(
        await scalar("select count(*) as v from public.payment_webhook_events where org_id = $1", [
          world.a.id,
        ])
      )
    ).toBeGreaterThan(0)

    for (const actor of [manager(), staff(), daycareManager(), newcomer()]) {
      const rows = await asRole(world.db, actor, (tx) =>
        tx.query<{ id: string }>(
          "select id from public.payment_webhook_events where org_id = $1",
          [world.a.id]
        )
      )
      expect(rows, "a non-owner read the raw gateway payload").toHaveLength(0)
    }

    expect(
      (
        await asRole(world.db, owner(), (tx) =>
          tx.query("select id from public.payment_webhook_events where org_id = $1", [world.a.id])
        )
      ).length
    ).toBeGreaterThan(0)
  })

  it("keeps the gateway connection itself to the org owner too", async () => {
    for (const actor of [manager(), staff(), daycareManager()]) {
      const rows = await asRole(world.db, actor, (tx) =>
        tx.query<{ id: string }>(
          "select id from public.payment_gateway_connections where org_id = $1",
          [world.a.id]
        )
      )
      expect(rows).toHaveLength(0)
    }
  })
})
