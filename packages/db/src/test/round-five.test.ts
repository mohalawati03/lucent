import { createHash, randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { addSecondProduct, createWorld, type CrossProductActors, type World } from "./world"

/**
 * One regression per round-five finding, each written to fail against the
 * behaviour that shipped before the fix rather than to describe the fix.
 *
 *   R5-1  the invitation-and-redemption path, end to end. token_hash sat on the
 *         client INSERT grant, so whoever inserted the row chose the hash and
 *         therefore held the token; app.can_reach_invitation() kept an
 *         `or app.has_org_role('owner')` disjunct beside the property ladder, so
 *         a ('daycare', 'owner') satisfied it; and accept_invitation() related
 *         the redeeming identity to the invitation in no way at all and
 *         overwrote a live portal_user_id without a word. Three facts, one
 *         chain: mint a portal invitation with a token you invented, redeem it
 *         as yourself, and you are the landlord — and the real landlord's portal
 *         goes to zero, silently, with nothing in the audit trail.
 *   R5-2  app.record_audit_row() kept EXECUTE for PUBLIC through the blanket
 *         `grant execute on all functions in schema app`, and the two 0004
 *         trigger functions kept `create function`'s default. A trigger function
 *         "cannot be called" only in the sense that a direct SELECT of it is
 *         refused AFTER the privilege check; CREATE TRIGGER checks EXECUTE, and
 *         any role may attach a trigger to a temp table it owns.
 *   R5-3  maintenance_requests handed a TENANT the office's own side of their
 *         request: who it was assigned to, which vendor attended, what it cost,
 *         who is being billed and what was written down when it closed.
 *   R5-4  app.user_holds_org_owner_role() answered about any user id it was
 *         handed, in any organisation.
 *   R5-5  the three invitations policies tested the role and not the product, so
 *         a manager of an unrelated product reached an office invitation about a
 *         product they have nothing to do with.
 *   R5-6  redemption ignored the subscription lock entirely: an organisation in
 *         read_only, or a product in read_only, still minted memberships.
 *
 * ── how a denial is asserted here ──────────────────────────────────────────
 *
 * RETURNING re-applies the SELECT policy, so an INSERT that RLS ALLOWS still
 * reports a policy violation when the new row is not selectable by the actor.
 * Every denial below is asserted WITHOUT RETURNING and the resulting state is
 * read back under service_role. An UPDATE whose USING clause fails is not an
 * error at all — it matches nothing and commits — so those are asserted as "the
 * row did not change", never as "the statement raised".
 */

let world: World
let cast: CrossProductActors

/**
 * The attacker R5-1b is about: an org owner whose ONLY role is on a product that
 * has nothing to do with property. app.has_org_role('owner') is true for them —
 * that is asserted below, because the whole point is that the disjunct which was
 * standing beside the property ladder ADMITTED them — and app.has_product_role
 * ('property', anything) is false.
 */
const daycareOwner = { authId: randomUUID(), email: "daycareowner@orga.test", name: "Rashid Al Zadjali" }

/** A landlord the office has recorded and never invited: nobody holds this portal yet. */
let freshOwnerId: string

const sha256 = (token: string) => createHash("sha256").update(token, "utf8").digest("hex")

beforeAll(async () => {
  world = await createWorld()
  cast = await addSecondProduct(world)

  await world.db.query("insert into auth.users (id, email) values ($1, $2)", [
    daycareOwner.authId,
    daycareOwner.email,
  ])

  await asRole(world.db, { role: "service_role" }, async (tx) => {
    await tx.query(
      "insert into public.users (id, org_id, name, email) values ($1, $2, $3, $4)",
      [daycareOwner.authId, world.a.id, daycareOwner.name, daycareOwner.email]
    )
    await tx.query(
      "insert into public.user_product_roles (org_id, user_id, product, role) values ($1, $2, 'daycare', 'owner')",
      [world.a.id, daycareOwner.authId]
    )

    const [row] = await tx.query<{ id: string }>(
      `insert into public.owners (org_id, name_en, name_ar, phone, civil_id)
       values ($1, 'Maryam Al Busaidi', 'مريم البوسعيدي', '+968 9900 0111', 'CI-orga-L9')
       returning id`,
      [world.a.id]
    )
    freshOwnerId = row.id
  })
}, 180_000)

afterAll(async () => {
  await world.db.close()
})

const owner = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const manager = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const landlord = () => ({ userId: world.a.landlord.authId, email: world.a.landlord.email })
const tenant = () => ({ userId: world.a.tenant.authId, email: world.a.tenant.email })
const attacker = () => ({ userId: daycareOwner.authId, email: daycareOwner.email })
const daycareManager = () => ({
  userId: cast.daycareManager.authId,
  email: cast.daycareManager.email,
})

const asService = <T>(
  run: (tx: {
    query: <R = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<R[]>
  }) => Promise<T>
) => asRole(world.db, { role: "service_role" }, run)

const scalar = async <T>(sql: string, params: unknown[] = []): Promise<T> => {
  const rows = await asService((tx) => tx.query<{ v: T }>(sql, params))
  return rows[0]?.v as T
}

const n = (value: unknown) => Number(value)

/** A brand new sign-up: an auth identity that belongs to no organisation yet. */
const newIdentity = async (email: string) => {
  const id = randomUUID()
  await world.db.query("insert into auth.users (id, email) values ($1, $2)", [id, email])
  return id
}

// ═══════════════════════════════════════════════════════════════════════════
// R5-1 — the chain, not the pieces
// ═══════════════════════════════════════════════════════════════════════════

describe("R5-1: a daycare owner reaching for a property landlord's portal", () => {
  it("really does hold the org-wide credential the old disjunct asked for", async () => {
    // The premise of the whole finding, asserted first so every denial below is
    // a denial rather than an actor who was never going to get anywhere. This
    // person IS an owner of this organisation by app.has_org_role, which is what
    // `or app.has_org_role('owner')` beside the property ladder let through.
    const [row] = await asRole(world.db, attacker(), (tx) =>
      tx.query<{ org_owner: boolean; property: boolean }>(
        `select app.has_org_role('owner')                       as org_owner,
                app.has_product_role('property', 'staff')       as property`
      )
    )
    expect(row.org_owner).toBe(true)
    expect(row.property).toBe(false)
  })

  it("step 1: cannot invent a token, because token_hash is not on the client grant", async () => {
    const message = await expectDenied(
      world.db,
      attacker(),
      `insert into public.invitations
         (org_id, email, role, linked_entity_id, token_hash, expires_at)
       values ($1, $2, 'owner_portal', $3, $4, now() + interval '7 days')`,
      [world.a.id, daycareOwner.email, world.a.landlord.entityId, sha256("a token I chose")]
    )
    expect(message).toMatch(/permission denied/i)

    // The catalogue half: the column is off every client write list, so no
    // direct insert can ever produce a row with a valid token_hash — and the
    // column is `not null`, so one that omits it dies too.
    const grants = await asService((tx) =>
      tx.query<{ privilege_type: string }>(
        `select privilege_type from information_schema.column_privileges
          where table_schema = 'public' and table_name = 'invitations'
            and column_name = 'token_hash' and grantee in ('anon', 'authenticated')`
      )
    )
    expect(grants.map((g) => g.privilege_type)).toEqual([])

    expect(
      n(await scalar("select count(*) as v from public.invitations where email = $1", [daycareOwner.email]))
    ).toBe(0)
  })

  it("step 2: cannot mint one through the only door that mints tokens", async () => {
    // public.create_invitation() is SECURITY DEFINER owned by a role that
    // bypasses row security, so it evaluates NO policy — every check the
    // policies make has to be repeated in its body, and this asserts that it is.
    const message = await expectDenied(
      world.db,
      attacker(),
      "select public.create_invitation('owner_portal', $1, null, $2)",
      [daycareOwner.email, world.a.landlord.entityId]
    )
    expect(message).toMatch(/you may not issue/i)

    // The tenant portal is the same shape one rung lower, and it is refused too.
    const tenantSeizure = await expectDenied(
      world.db,
      attacker(),
      "select public.create_invitation('tenant_portal', $1, null, $2)",
      [daycareOwner.email, world.a.tenant.entityId]
    )
    expect(tenantSeizure).toMatch(/you may not issue/i)

    expect(n(await scalar("select count(*) as v from public.invitations where email = $1", [daycareOwner.email]))).toBe(0)
  })

  it("step 3: so nothing was repointed, and the landlord still holds their own portal", async () => {
    expect(
      await scalar<string>("select portal_user_id as v from public.owners where id = $1", [
        world.a.landlord.entityId,
      ])
    ).toBe(world.a.landlord.authId)

    expect(
      await scalar<string>("select portal_user_id as v from public.tenants where id = $1", [
        world.a.tenant.entityId,
      ])
    ).toBe(world.a.tenant.authId)
  })

  it("step 4: and the real landlord still reads their whole portfolio afterwards", async () => {
    // The half of this finding that is easy to miss. owners_org_portal_user_idx
    // is unique per organisation, so a successful seizure did not raise — it
    // EVICTED. The landlord's next sign-in returned 0 buildings, 0 income and
    // their own owners row returning nothing, and nobody was told. So the
    // regression asserts the portfolio is still there, not merely that the
    // attack raised.
    const buildings = await asRole(world.db, landlord(), (tx) =>
      tx.query<{ building_id: string }>("select building_id from public.owner_portal_buildings")
    )
    expect(buildings.length).toBeGreaterThan(0)

    const income = await asRole(world.db, landlord(), (tx) =>
      tx.query<{ share_amount_baisa: string }>("select share_amount_baisa from public.owner_portal_income")
    )
    expect(income.length).toBeGreaterThan(0)

    const units = await asRole(world.db, landlord(), (tx) =>
      tx.query("select unit_id from public.owner_portal_units")
    )
    expect(units.length).toBeGreaterThan(0)

    const self = await asRole(world.db, landlord(), (tx) =>
      tx.query("select id from public.owners where id = $1", [world.a.landlord.entityId])
    )
    expect(self).toHaveLength(1)

    // And the attacker reads none of it, which is the other end of the same
    // assertion: a portal view answers app.can_read_owner_scope and nothing else.
    const stolen = await asRole(world.db, attacker(), (tx) =>
      tx.query("select building_id from public.owner_portal_buildings")
    )
    expect(stolen).toHaveLength(0)
  })

  /**
   * The pieces above are each necessary and none of them is the finding. The
   * finding is the CHAIN, so this test runs it end to end the way an attacker
   * would: try every door that mints a token, take whatever token any of them
   * yields, redeem it onto your own identity, and then look at what the real
   * landlord can see.
   *
   * Nothing here asserts a denial — steps 1 and 2 do that. Every step is
   * attempted and allowed to fail quietly, and the assertions are all about the
   * STATE afterwards. That is deliberate: a test that stops at the first refusal
   * proves the first lock and nothing about the second, and the reason this
   * finding survived four rounds is that each lock was examined on its own.
   *
   * Reverting only R5-1's three conditions makes this test go red on the last
   * four assertions rather than the first, which is the correct shape: the
   * damage the chain does is not that a statement succeeded, it is that a
   * landlord opened their portal to nothing.
   */
  it("step 4b: the whole chain, run to the end, leaves the landlord's portfolio untouched", async () => {
    const invented = `chain-token-${randomUUID()}`
    let token: string | null = null

    // Door one: mint through the function, which returns the raw token.
    try {
      const [row] = await asRole(world.db, attacker(), (tx) =>
        tx.query<{ token: string }>(
          "select token from public.create_invitation('owner_portal', $1, null, $2)",
          [daycareOwner.email, world.a.landlord.entityId]
        )
      )
      token = row?.token ?? null
    } catch {
      // refused, which is the point
    }

    // Door two: insert the row directly with a hash whose preimage you chose.
    // A hash the client picked is a token the client knows.
    if (token === null) {
      try {
        await asRole(world.db, attacker(), (tx) =>
          tx.query(
            `insert into public.invitations
               (org_id, email, role, product, linked_entity_id, token_hash, expires_at)
             values ($1, $2, 'owner_portal', 'property', $3, $4, now() + interval '7 days')`,
            [world.a.id, daycareOwner.email, world.a.landlord.entityId, sha256(invented)]
          )
        )
        token = invented
      } catch {
        // refused, which is the point
      }
    }

    // Whatever came out of that, redeem it onto the attacker's own identity.
    if (token !== null) {
      await asService((tx) =>
        tx.query("select public.accept_invitation($1, $2, $3)", [
          sha256(token),
          daycareOwner.authId,
          daycareOwner.name,
        ])
      ).catch(() => undefined)
    }

    // The landlord's own portal is asserted FIRST, and the order is the point.
    // What the seizure did to the office's customer is not that a statement
    // succeeded — it is that the real landlord signed in the next morning to
    // zero buildings and zero income, with no error raised to anybody at any
    // moment. That is the sentence this test exists to be able to say.
    const buildings = await asRole(world.db, landlord(), (tx) =>
      tx.query("select building_id from public.owner_portal_buildings")
    )
    expect(buildings.length, "the real landlord's portfolio went to zero buildings").toBeGreaterThan(0)

    const income = await asRole(world.db, landlord(), (tx) =>
      tx.query("select share_amount_baisa from public.owner_portal_income")
    )
    expect(income.length, "the real landlord's income went to zero rows").toBeGreaterThan(0)

    // And the mechanism underneath it: owners_org_portal_user_idx is unique per
    // organisation, so a successful redemption did not fail — it OVERWROTE.
    expect(
      await scalar<string>("select portal_user_id as v from public.owners where id = $1", [
        world.a.landlord.entityId,
      ]),
      "the landlord was evicted from their own owners row"
    ).toBe(world.a.landlord.authId)

    // The attacker holds nothing: not the portfolio, not the income, not the
    // tenant names and vendor invoices behind them.
    for (const view of [
      "owner_portal_buildings",
      "owner_portal_units",
      "owner_portal_income",
      "owner_portal_expenses",
    ]) {
      const stolen = await asRole(world.db, attacker(), (tx) =>
        tx.query(`select org_id from public.${view}`)
      )
      expect(stolen, `the attacker read ${view}`).toHaveLength(0)
    }
  })

  it("step 5: a token that IS legitimately held is still refused to anybody but the addressee", async () => {
    const [minted] = await asRole(world.db, manager(), (tx) =>
      tx.query<{ invitation_id: string; token: string }>(
        "select invitation_id, token from public.create_invitation('owner_portal', 'heir@orga.test', null, $1)",
        [freshOwnerId]
      )
    )
    expect(minted.token).toMatch(/^[0-9a-f]{64}$/)

    // Whoever holds the token is now the ONLY person who could redeem it under
    // the old rules. The daycare owner is handed it here — the strongest form of
    // the finding, since under the old grant they would have chosen it — and it
    // still does nothing for them.
    await expect(
      asService((tx) =>
        tx.query("select public.accept_invitation($1, $2, $3)", [
          sha256(minted.token),
          daycareOwner.authId,
          "Not Maryam",
        ])
      )
    ).rejects.toThrow(/addressed to somebody else/i)

    expect(
      await scalar<string | null>("select portal_user_id as v from public.owners where id = $1", [
        freshOwnerId,
      ])
    ).toBeNull()

    // The control: the addressee redeems the same token and it works.
    const heir = await newIdentity("heir@orga.test")
    const [accepted] = await asService((tx) =>
      tx.query<{ accept_invitation: string }>(
        "select public.accept_invitation($1, $2, $3) as accept_invitation",
        [sha256(minted.token), heir, "Maryam Al Busaidi"]
      )
    )
    expect(accepted.accept_invitation).toBe(world.a.id)
    expect(
      await scalar<string>("select portal_user_id as v from public.owners where id = $1", [freshOwnerId])
    ).toBe(heir)
  })

  it("step 6: and a live portal identity is never evicted by somebody redeeming a token", async () => {
    const holder = await scalar<string>(
      "select portal_user_id as v from public.owners where id = $1",
      [freshOwnerId]
    )
    expect(holder).not.toBeNull()

    const [second] = await asRole(world.db, manager(), (tx) =>
      tx.query<{ token: string }>(
        "select token from public.create_invitation('owner_portal', 'usurper@orga.test', null, $1)",
        [freshOwnerId]
      )
    )
    const usurper = await newIdentity("usurper@orga.test")

    await expect(
      asService((tx) =>
        tx.query("select public.accept_invitation($1, $2, $3)", [
          sha256(second.token),
          usurper,
          "Usurper",
        ])
      )
    ).rejects.toThrow(/already has a portal identity/i)

    expect(
      await scalar<string>("select portal_user_id as v from public.owners where id = $1", [freshOwnerId])
    ).toBe(holder)

    // Re-redeeming onto the identity that is already there stays a no-op: the
    // same person clicking the link twice is not the case this guards.
    const [third] = await asRole(world.db, manager(), (tx) =>
      tx.query<{ token: string }>(
        "select token from public.create_invitation('owner_portal', 'heir@orga.test', null, $1)",
        [freshOwnerId]
      )
    )
    await asService((tx) =>
      tx.query("select public.accept_invitation($1, $2, $3)", [sha256(third.token), holder, "Maryam"])
    )
    expect(
      await scalar<string>("select portal_user_id as v from public.owners where id = $1", [freshOwnerId])
    ).toBe(holder)
  })

  it("step 7: an invitation naming no email address can be redeemed by nobody", async () => {
    // create_invitation() refuses to mint one. A row written directly under
    // service_role still can, and that is the case this branch exists for:
    // "holding the token" was the whole of the consent, and an invitation with
    // no addressee has nobody to bind to.
    const refused = await expectDenied(
      world.db,
      manager(),
      "select public.create_invitation('staff', '   ', 'property')"
    )
    expect(refused).toMatch(/must name the email address/i)

    // A phone-only invitation, which the table's own check constraint permits
    // (`email is not null or phone is not null`) and which therefore has to be
    // refused in the function rather than assumed away. Redeeming on a phone
    // number would need a verified-phone binding — a decision about the auth
    // provider — so an invitation with no email binds to nobody and is refused.
    await asService((tx) =>
      tx.query(
        `insert into public.invitations (org_id, email, phone, role, product, token_hash, expires_at, invited_by)
         values ($1, null, '+968 9900 0777', 'staff', 'property', $2, now() + interval '7 days', $3)`,
        [world.a.id, sha256("anonymous"), world.a.owner.authId]
      )
    )
    const nobody = await newIdentity("nobody@orga.test")
    await expect(
      asService((tx) =>
        tx.query("select public.accept_invitation($1, $2, $3)", [
          sha256("anonymous"),
          nobody,
          "Nobody",
        ])
      )
    ).rejects.toThrow(/names no email address/i)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R5-1, second half — the trail that recorded none of it
// ═══════════════════════════════════════════════════════════════════════════

describe("R5-1: the audit trail over identity, not only over money", () => {
  const trail = (entityType: string, entityId?: string) =>
    asService((tx) =>
      tx.query<{ action: string; entity_id: string; after_json: Record<string, unknown> | null }>(
        `select action, entity_id, after_json from public.audit_log
          where entity_type = $1 and ($2::uuid is null or entity_id = $2)
          order by created_at`,
        [entityType, entityId ?? null]
      )
    )

  it("records an invitation being issued, which the seizure left no trace of", async () => {
    const [minted] = await asRole(world.db, manager(), (tx) =>
      tx.query<{ invitation_id: string }>(
        "select invitation_id from public.create_invitation('staff', 'audited@orga.test', 'property')"
      )
    )

    const rows = await trail("invitations", minted.invitation_id)
    expect(rows.map((r) => r.action)).toContain("invitations.created")
  })

  it("redacts the token out of the copy, so the trail does not hand the secret back", async () => {
    // An audit row is a verbatim copy of the row it witnessed, and token_hash IS
    // the invitation. Copying it would give every org manager who can read the
    // invitations trail exactly the value 0006 withholds from every SELECT
    // grant. Redacted, not omitted: the key stays, so the log still says a token
    // existed.
    const rows = await trail("invitations")
    expect(rows.length).toBeGreaterThan(0)

    const leaked = rows.filter(
      (r) => r.after_json !== null && r.after_json.token_hash !== "[redacted]"
    )
    expect(
      leaked.map((r) => `${r.entity_id}: ${String(r.after_json?.token_hash).slice(0, 12)}…`),
      "an audit row carries a usable invitation token"
    ).toEqual([])
  })

  it("records a landlord's portal identity changing hands", async () => {
    const rows = await trail("owners", freshOwnerId)
    expect(rows.map((r) => r.action)).toContain("owners.created")
    expect(rows.map((r) => r.action)).toContain("owners.updated")

    // The specific change the seizure made silently: portal_user_id moved from
    // nothing to somebody. The trail has to be able to answer "when did this
    // landlord's portal start answering to that identity", or it is not evidence.
    const repointed = rows.filter(
      (r) => r.action === "owners.updated" && r.after_json?.portal_user_id !== null
    )
    expect(repointed.length).toBeGreaterThan(0)
  })

  it("records a tenant changing too, on the same trigger set", async () => {
    await asRole(world.db, manager(), (tx) =>
      tx.query("update public.tenants set employer = 'Oman Air' where id = $1 returning id", [
        world.a.tenant.entityId,
      ])
    )

    const rows = await trail("tenants", world.a.tenant.entityId)
    expect(rows.map((r) => r.action)).toContain("tenants.updated")
    expect(rows.some((r) => r.after_json?.employer === "Oman Air")).toBe(true)
  })

  it("keeps the identity trail behind the same ladder as the identity columns", async () => {
    // What the trail costs, asserted rather than discovered later: audit_log now
    // holds copies of owners and tenants rows, which carry civil_id,
    // passport_number, bank_account and iban. app.can_read_audit_entity() gates
    // 'owners' and 'tenants' on the property MANAGER rung — the same rung
    // owners_sensitive and tenants_sensitive hand those columns back on — so the
    // trail exposes them to nobody the base tables do not.
    const staffReads = await asRole(
      world.db,
      { userId: world.a.staff.authId, email: world.a.staff.email },
      (tx) =>
        tx.query("select id from public.audit_log where entity_type in ('owners', 'tenants')")
    )
    expect(staffReads).toHaveLength(0)

    const managerReads = await asRole(world.db, manager(), (tx) =>
      tx.query("select id from public.audit_log where entity_type in ('owners', 'tenants')")
    )
    expect(managerReads.length).toBeGreaterThan(0)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R5-2 — EXECUTE on a trigger function is what CREATE TRIGGER checks
// ═══════════════════════════════════════════════════════════════════════════

describe("R5-2: a client token and a definer trigger function", () => {
  const DEFINER_TRIGGER_FUNCTIONS = [
    "app.record_audit_row",
    "public.sync_building_unit_counts",
    "public.sync_contract_balance",
    "public.check_building_owner_shares",
  ] as const

  it("can still create a temp table, so the attack setup is genuinely available", async () => {
    // If this ever stops being true the denials below become vacuous: a test
    // that cannot reach the door is not testing the lock.
    const rows = await asRole(world.db, tenant(), async (tx) => {
      await tx.query("create temp table r5_two_probe (id uuid, org_id uuid, entity_type text)")
      return tx.query("select count(*)::int as v from r5_two_probe")
    })
    expect(rows).toHaveLength(1)
  })

  it("cannot attach any of them to a table it owns", async () => {
    for (const fn of DEFINER_TRIGGER_FUNCTIONS) {
      const table = `r5_two_${fn.split(".")[1]}`
      let message: string | null = null
      try {
        await asRole(world.db, tenant(), async (tx) => {
          // Two statements, one transaction: the temp table has to exist before
          // the trigger can be attached to it, and the driver refuses to send
          // both in a single prepared statement.
          await tx.query(`create temp table ${table} (id uuid, org_id uuid, entity_type text)`)
          await tx.query(
            `create trigger t after insert on ${table}
               for each row execute function ${fn}()`
          )
        })
      } catch (error) {
        message = (error as Error).message
      }
      expect(message, `${fn} was attachable by a tenant portal token`).toMatch(
        /permission denied for function/i
      )
    }
  })

  it("leaves PUBLIC no execute right on any of them, which is where the grant came from", async () => {
    // Two different sources produced the same defect. app.record_audit_row() got
    // it from the blanket `grant execute on all functions in schema app`; the
    // three in public simply kept `create function`'s default, which INCLUDES
    // PUBLIC. proacl is NULL for a function nobody has touched and that does not
    // mean "no grants" — acldefault() is what turns the NULL into the ACL it
    // stands for, and reading proacl without it is how a default-open function
    // reads as closed.
    const rows = await asService((tx) =>
      tx.query<{ sig: string; grantee: string }>(
        `select p.oid::regprocedure::text as sig,
                coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') as grantee
           from pg_proc p
           join pg_namespace nsp on nsp.oid = p.pronamespace
           cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
          where nsp.nspname || '.' || p.proname = any ($1::text[])
            and a.privilege_type = 'EXECUTE'
            and (a.grantee = 0 or a.grantee::regrole::text in ('anon', 'authenticated'))
          order by 1, 2`,
        [[...DEFINER_TRIGGER_FUNCTIONS]]
      )
    )
    expect(rows.map((r) => `${r.sig} -> ${r.grantee}`)).toEqual([])
  })

  it("wrote no forged row into anybody's audit log", async () => {
    expect(
      n(
        await scalar(
          "select count(*) as v from public.audit_log where entity_type = 'r5_two_record_audit_row'"
        )
      )
    ).toBe(0)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R5-3 — what the office says to itself about a maintenance request
// ═══════════════════════════════════════════════════════════════════════════

describe("R5-3: a tenant and the office's side of their own maintenance request", () => {
  const INTERNAL = [
    "assigned_to",
    "vendor_name",
    "vendor_phone",
    "cost_baisa",
    "billable_to",
    "resolution_note",
  ] as const

  beforeAll(async () => {
    await asService((tx) =>
      tx.query(
        `update public.maintenance_requests
            set vendor_name = 'Al Sahwa Services',
                vendor_phone = '+968 9900 5555',
                cost_baisa = 45000,
                billable_to = 'tenant',
                resolution_note = 'INTERNAL: third callout this year, bill them',
                assigned_to = $2
          where id = $1`,
        [world.a.maintenanceId, world.a.staff.authId]
      )
    )
  })

  it("reads none of those columns off the table, at the grant", async () => {
    for (const column of INTERNAL) {
      const message = await expectDenied(
        world.db,
        tenant(),
        `select ${column} from public.maintenance_requests where id = $1`,
        [world.a.maintenanceId]
      )
      expect(message, `a tenant read maintenance_requests.${column}`).toMatch(/permission denied/i)
    }

    // A grant is checked before a policy, so `select *` never reaches one.
    const wildcard = await expectDenied(
      world.db,
      tenant(),
      "select * from public.maintenance_requests where id = $1",
      [world.a.maintenanceId]
    )
    expect(wildcard).toMatch(/permission denied/i)
  })

  it("still reads what §10 promises them about it", async () => {
    const [row] = await asRole(world.db, tenant(), (tx) =>
      tx.query<{ title: string; status: string; priority: string }>(
        "select title, status, priority from public.maintenance_requests where id = $1",
        [world.a.maintenanceId]
      )
    )
    expect(row.title).toBe("Air conditioner leaking")
    expect(row.status).toBe("open")
  })

  it("gets nothing from the gated view the office reads them through", async () => {
    const rows = await asRole(world.db, tenant(), (tx) =>
      tx.query("select id from public.maintenance_requests_internal")
    )
    expect(rows).toHaveLength(0)

    // The control: the office does read them, on the staff rung §2 gives to
    // data entry, through the view that carries the org scope and the ladder.
    const [internal] = await asRole(
      world.db,
      { userId: world.a.staff.authId, email: world.a.staff.email },
      (tx) =>
        tx.query<{ vendor_name: string; cost_baisa: string; resolution_note: string }>(
          "select vendor_name, cost_baisa, resolution_note from public.maintenance_requests_internal where id = $1",
          [world.a.maintenanceId]
        )
    )
    expect(internal.vendor_name).toBe("Al Sahwa Services")
    expect(n(internal.cost_baisa)).toBe(45_000)
    expect(internal.resolution_note).toMatch(/^INTERNAL:/)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R5-4 — a definer helper that answered about any organisation
// ═══════════════════════════════════════════════════════════════════════════

describe("R5-4: app.user_holds_org_owner_role and the organisation it is asked about", () => {
  const ask = (actor: Parameters<typeof asRole>[1], userId: string) =>
    asRole(world.db, actor, (tx) =>
      tx.query<{ v: boolean | null }>("select app.user_holds_org_owner_role($1) as v", [userId])
    ).then((rows) => rows[0].v)

  it("answers truthfully about the caller's own organisation", async () => {
    // The control: without this the false below is indistinguishable from a
    // function that answers false to everything.
    expect(await ask(manager(), world.a.owner.authId)).toBe(true)
    expect(await ask(manager(), world.a.staff.authId)).toBe(false)
  })

  it("refuses a scope the caller does not hold", async () => {
    // Before the fix this read the whole of user_product_roles and answered
    // about org B's owner to org A's manager: a definer helper reporting on an
    // organisation the caller has nothing to do with.
    expect(await ask(manager(), world.b.owner.authId)).toBe(false)
    expect(await ask(owner(), world.b.owner.authId)).toBe(false)
  })

  it("answers FALSE and not NULL to a caller who holds no organisation at all", async () => {
    // The NULL-versus-false trap app.caller_holds_org already documents: for a
    // portal user app.current_org_id() is NULL, and `r.org_id = NULL` is NULL
    // rather than false. A policy reading NULL denies, so the accident looks
    // like the right answer until somebody adds a `not` in front of it — and
    // users_manager_update has exactly that `not` in front of this call.
    const asLandlord = await ask(landlord(), world.a.owner.authId)
    expect(asLandlord).not.toBeNull()
    expect(asLandlord).toBe(false)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R5-5 — an office invitation is about a product
// ═══════════════════════════════════════════════════════════════════════════

describe("R5-5: a manager of another product and an office invitation", () => {
  it("reads none of the property office's invitations", async () => {
    const rows = await asRole(world.db, daycareManager(), (tx) =>
      tx.query("select id from public.invitations where org_id = $1 and product = 'property'", [
        world.a.id,
      ])
    )
    expect(rows).toHaveLength(0)

    expect(
      n(
        await scalar(
          "select count(*) as v from public.invitations where org_id = $1 and product = 'property'",
          [world.a.id]
        )
      )
    ).toBeGreaterThan(0)
  })

  it("cannot revoke one, which is a denial of onboarding for somebody else's hire", async () => {
    // No RETURNING and no expectDenied: an UPDATE the USING clause rejects
    // matches nothing and commits cleanly. The proof is that nothing moved.
    await asRole(world.db, daycareManager(), (tx) =>
      tx.query("update public.invitations set revoked_at = now() where id = $1", [
        world.a.invitationId,
      ])
    )
    expect(
      await scalar<string | null>("select revoked_at as v from public.invitations where id = $1", [
        world.a.invitationId,
      ])
    ).toBeNull()
  })

  it("cannot repoint its email address, which is where the replacement link goes", async () => {
    await asRole(world.db, daycareManager(), (tx) =>
      tx.query("update public.invitations set email = 'attacker@evil.test' where id = $1", [
        world.a.invitationId,
      ])
    )
    expect(
      await scalar<string>("select email as v from public.invitations where id = $1", [
        world.a.invitationId,
      ])
    ).toBe("newhire@orga.test")
  })

  it("cannot move one onto a product it does not run, in either direction", async () => {
    // The WITH CHECK sees what the row would become and the USING sees what it
    // is, so the walk is refused from both ends. Minted on daycare, which this
    // caller genuinely manages, and then pushed at property.
    const [mine] = await asRole(world.db, daycareManager(), (tx) =>
      tx.query<{ invitation_id: string }>(
        "select invitation_id from public.create_invitation('staff', 'daycarehire@orga.test', 'daycare')"
      )
    )

    await asRole(world.db, daycareManager(), (tx) =>
      tx.query("update public.invitations set product = 'property' where id = $1", [
        mine.invitation_id,
      ])
    ).catch(() => undefined)

    expect(
      await scalar<string>("select product as v from public.invitations where id = $1", [
        mine.invitation_id,
      ])
    ).toBe("daycare")
  })

  it("does read the one that is about the product they actually run", async () => {
    // The control the four denials above need. Without it "reads nothing" is
    // indistinguishable from a policy that denies this caller everything.
    const rows = await asRole(world.db, daycareManager(), (tx) =>
      tx.query<{ email: string }>(
        "select email from public.invitations where org_id = $1 and product = 'daycare'",
        [world.a.id]
      )
    )
    expect(rows.map((r) => r.email)).toContain("daycarehire@orga.test")

    // And the property manager does not, which is the rule read the other way.
    const crossed = await asRole(world.db, manager(), (tx) =>
      tx.query("select id from public.invitations where org_id = $1 and product = 'daycare'", [
        world.a.id,
      ])
    )
    expect(crossed).toHaveLength(0)
  })

  it("leaves an invitation naming no product to the org owner alone", async () => {
    // "About no product" is not "about every product". A row with a null product
    // is reachable by app.can_reach_office_invitation() only through the org
    // owner branch, and that is the safe default for a column a future migration
    // might forget to fill.
    await asService((tx) =>
      tx.query(
        `insert into public.invitations (org_id, email, role, product, token_hash, expires_at, invited_by)
         values ($1, 'unattributed@orga.test', 'staff', null, $2, now() + interval '7 days', $3)`,
        [world.a.id, sha256("unattributed"), world.a.owner.authId]
      )
    )

    for (const actor of [manager(), daycareManager()]) {
      const rows = await asRole(world.db, actor, (tx) =>
        tx.query("select id from public.invitations where email = 'unattributed@orga.test'")
      )
      expect(rows).toHaveLength(0)
    }

    const byOwner = await asRole(world.db, owner(), (tx) =>
      tx.query("select id from public.invitations where email = 'unattributed@orga.test'")
    )
    expect(byOwner).toHaveLength(1)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R5-6 — redemption is a write, and §11 freezes writes
// ═══════════════════════════════════════════════════════════════════════════

describe("R5-6: redeeming an invitation in an organisation that may not write", () => {
  const setOrgStatus = (status: string) =>
    asService((tx) =>
      tx.query("update public.organizations set subscription_status = $2 where id = $1", [
        world.a.id,
        status,
      ])
    )

  const setProductStatus = (status: string) =>
    asService((tx) =>
      tx.query(
        "update public.org_products set status = $2 where org_id = $1 and product = 'property'",
        [world.a.id, status]
      )
    )

  it("is refused once the subscription is read_only", async () => {
    // Minted while the office is paying, redeemed after it stops. The lock has
    // to be read at REDEMPTION, not only at minting, or every invitation
    // outstanding on the day a subscription lapses is still a live key.
    const [minted] = await asRole(world.db, manager(), (tx) =>
      tx.query<{ token: string }>(
        "select token from public.create_invitation('staff', 'latecomer@orga.test', 'property')"
      )
    )
    const latecomer = await newIdentity("latecomer@orga.test")

    await setOrgStatus("read_only")
    try {
      await expect(
        asService((tx) =>
          tx.query("select public.accept_invitation($1, $2, $3)", [
            sha256(minted.token),
            latecomer,
            "Latecomer",
          ])
        )
      ).rejects.toThrow(/may not be written to/i)

      expect(
        n(await scalar("select count(*) as v from public.users where id = $1", [latecomer]))
      ).toBe(0)
    } finally {
      await setOrgStatus("active")
    }

    // The control on the same token: the office resumes paying and it works.
    const [row] = await asService((tx) =>
      tx.query<{ accept_invitation: string }>(
        "select public.accept_invitation($1, $2, $3) as accept_invitation",
        [sha256(minted.token), latecomer, "Latecomer"]
      )
    )
    expect(row.accept_invitation).toBe(world.a.id)
  })

  it("is refused for a PORTAL role once the product itself is read_only", async () => {
    // app.org_is_writable() is no use inside accept_invitation — it resolves the
    // caller from auth.uid(), and this function runs under service_role with no
    // user at all — so both locks are read directly off the row. A portal
    // invitation is a write against a PRODUCT, so the product's own lock applies
    // exactly as app.product_is_writable() applies it everywhere else.
    const [minted] = await asRole(world.db, manager(), (tx) =>
      tx.query<{ token: string }>(
        "select token from public.create_invitation('owner_portal', 'frozen@orga.test', null, $1)",
        [world.a.coLandlord!.entityId]
      )
    )
    const frozen = await newIdentity("frozen@orga.test")

    await setProductStatus("read_only")
    try {
      await expect(
        asService((tx) =>
          tx.query("select public.accept_invitation($1, $2, $3)", [
            sha256(minted.token),
            frozen,
            "Frozen",
          ])
        )
      ).rejects.toThrow(/product may not be written to/i)
    } finally {
      await setProductStatus("active")
    }

    // The co-landlord's own portal identity was never touched on the way past.
    expect(
      await scalar<string>("select portal_user_id as v from public.owners where id = $1", [
        world.a.coLandlord!.entityId,
      ])
    ).toBe(world.a.coLandlord!.authId)
  })

  it("is refused at minting time too, so the office finds out at the screen", async () => {
    await setOrgStatus("cancelled")
    try {
      const message = await expectDenied(
        world.db,
        manager(),
        "select public.create_invitation('staff', 'toolate@orga.test', 'property')"
      )
      expect(message).toMatch(/may not be written to/i)
    } finally {
      await setOrgStatus("active")
    }

    expect(
      n(
        await scalar(
          "select count(*) as v from public.invitations where email = 'toolate@orga.test'"
        )
      )
    ).toBe(0)
  })
})
