import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { addSecondProduct, createWorld, type CrossProductActors, type World } from "./world"

/**
 * One regression per round-six finding, each written to fail against the
 * behaviour that shipped before the fix rather than to describe the fix.
 *
 *   R6-1  the LIVE one. app.can_read_audit_entity() left 'invitations' in the
 *         org-manager branch while round 5 moved public.invitations onto
 *         app.can_reach_invitation(role, product) AND put invitations under the
 *         audit trigger in the same pass. A ('daycare', 'manager') read 0 rows
 *         from invitations and read the verbatim copy instead: a landlord's
 *         email, phone, role and linked_entity_id — which names which customer
 *         a portal identity belongs to.
 *   R6-2  the other live one. invitations_manager_update tested WHO the
 *         invitation was about and never WHETHER IT WAS STILL LIVE, and nothing
 *         bounded expires_at once the row existed. A spent invitation was
 *         resurrected and redeemed a second time; another was dated to 2126.
 *   R6-3  three more entries in the same map gated on a ladder their base table
 *         no longer used: user_product_roles (any org manager, on every row),
 *         payment_webhook_events (a property manager, on an OWNER-only table)
 *         and notifications (any org manager, on a table that admits one
 *         person). None had a trigger, so none had leaked — the same defect
 *         waiting for the day somebody added one, exactly as round 5 did to
 *         invitations.
 *   R6-4  0006's own call-graph walk joined `callee.pronamespace =
 *         caller.pronamespace`, so it could never leave `app`. A portal root
 *         routed through ONE public. helper that consults the org-wide ladder
 *         passed the assertion cleanly — the check written to stop R5-1b would
 *         not have caught R5-1b one schema over.
 *   R6-5  every relation rule in 0006 and in catalogue-invariants.test.ts read
 *         `nspname = 'public'`, and line 83 grants usage on schema `app` to
 *         authenticated. Its regression lives in catalogue-invariants.test.ts,
 *         beside the rules it widens, and includes a view — which is neither
 *         'r' nor 'p' nor 'm' and slipped past all three of the old checks.
 *   R6-6  every *_staff_update policy carried the product ladder in its USING
 *         clause and dropped it from its WITH CHECK. No exploit was
 *         constructible, because USING runs first — but that is a statement
 *         about the OTHER policies on the table, and policies are permissive.
 *   R6-7  the argument above app.can_reach_portal_invitation() said the org
 *         owner's recovery route into the property product runs "on a table
 *         that carries an audit trigger". It did not carry one.
 *
 * ── how a denial is asserted here ──────────────────────────────────────────
 *
 * RETURNING re-applies the SELECT policy, so an INSERT that RLS ALLOWS still
 * reports a policy violation when the new row is not selectable by the actor,
 * and a test reading the error off a RETURNING clause passes against a live
 * hole. Denials are asserted without it and the state is read back under
 * service_role. An UPDATE whose USING clause fails is not an error at all — it
 * matches nothing and commits — so those are asserted as "the row did not
 * change", never as "the statement raised".
 */

let world: World
let cast: CrossProductActors

beforeAll(async () => {
  world = await createWorld()
  cast = await addSecondProduct(world)
}, 180_000)

afterAll(async () => {
  await world.db.close()
})

const person = (a: { authId: string; email: string }) => ({ userId: a.authId, email: a.email })

const orgOwner = () => person(world.a.owner)
const propertyManager = () => person(world.a.manager)
const propertyStaff = () => person(world.a.staff)
const daycareManager = () => person(cast.daycareManager)
const ghostOwner = () => person(cast.ghostOwner)
const newcomer = () => person(cast.newcomer)

const service = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, { role: "service_role" }, (tx) => tx.query<R>(sql, params))

const as = <R = Record<string, unknown>>(
  actor: Record<string, unknown>,
  sql: string,
  params: unknown[] = []
) => asRole(world.db, actor as never, (tx) => tx.query<R>(sql, params))

// ═══════════════════════════════════════════════════════════════════════════
// R6-1 — the audit copy of an invitation, on the invitation's own ladder
// ═══════════════════════════════════════════════════════════════════════════

describe("R6-1: the trail of an invitation", () => {
  type AuditRow = {
    id: string
    after_json: {
      email?: string
      phone?: string
      role?: string
      product?: string
      linked_entity_id?: string
      token_hash?: string
    } | null
  }

  const invitationTrail = (actor: Record<string, unknown>) =>
    as<AuditRow>(
      actor,
      `select id, after_json from public.audit_log
        where org_id = $1 and entity_type = 'invitations'
        order by created_at`,
      [world.a.id]
    )

  let portalInvitationId: string

  it("exists to be read at all: a portal invitation is minted and witnessed", async () => {
    const [minted] = await as<{ invitation_id: string; token: string }>(
      propertyManager(),
      `select * from public.create_invitation(
         'owner_portal', $1, null, $2, null, interval '7 days')`,
      ["newlandlord@orga.test", world.a.landlord.entityId]
    )
    expect(minted.invitation_id).toBeTruthy()
    portalInvitationId = minted.invitation_id

    const witnessed = await service<{ id: string }>(
      "select id from public.audit_log where entity_type = 'invitations' and entity_id = $1",
      [portalInvitationId]
    )
    expect(witnessed.length, "round 5's trigger on invitations is gone").toBeGreaterThan(0)
  })

  it("still admits the manager of the product the invitation is about", async () => {
    // The control. Without it the assertions below are also true of a trail
    // nobody can read, which is a different and wrong outcome.
    const rows = await invitationTrail(propertyManager())
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.some((r) => r.after_json?.linked_entity_id === world.a.landlord.entityId)).toBe(true)
  })

  it("is refused to a manager of an unrelated product, who IS an org manager", async () => {
    // The disjunct that used to admit them, asserted so the test cannot pass by
    // the daycare manager simply not ranking high enough.
    const [rank] = await as<{ org_manager: boolean; property: boolean }>(
      daycareManager(),
      `select app.has_org_role('manager') as org_manager,
              app.has_product_role('property', 'manager') as property`
    )
    expect(rank.org_manager, "the daycare manager no longer ranks org-manager").toBe(true)
    expect(rank.property).toBe(false)

    const base = await as(
      daycareManager(),
      "select id from public.invitations where org_id = $1",
      [world.a.id]
    )
    expect(base, "the base table leaked, which is a different finding").toHaveLength(0)

    expect(
      await invitationTrail(daycareManager()),
      "the audit copy of an invitation is readable by somebody the invitation is not"
    ).toHaveLength(0)
  })

  it("carries no email, phone or linked_entity_id to anybody the invitation is closed to", async () => {
    // The disclosure spelled out rather than counted: this is what the daycare
    // manager walked away with, and linked_entity_id is the part that names
    // WHICH customer a portal identity belongs to.
    for (const actor of [daycareManager(), ghostOwner(), newcomer(), propertyStaff()]) {
      const rows = await invitationTrail(actor)
      const payloads = rows.map((r) => JSON.stringify(r.after_json ?? {}))
      expect(payloads.filter((p) => p.includes(world.a.landlord.entityId))).toEqual([])
      expect(payloads.filter((p) => p.includes("newlandlord@orga.test"))).toEqual([])
    }
  })

  it("redacts the token even for the manager who may read the row", async () => {
    // The trail is a verbatim copy, and the hash IS the invitation.
    const rows = await invitationTrail(propertyManager())
    const hashes = rows.map((r) => r.after_json?.token_hash)
    expect(hashes.length).toBeGreaterThan(0)
    for (const hash of hashes) expect(hash).toBe("[redacted]")
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R6-2 — a spent invitation is finished, and expiry has a ceiling
// ═══════════════════════════════════════════════════════════════════════════

describe("R6-2: an invitation after it has been used", () => {
  const mint = async (expiresIn = "7 days") => {
    const [row] = await as<{ invitation_id: string; token: string }>(
      propertyManager(),
      `select * from public.create_invitation(
         'staff', $1, 'property', null, null, $2::interval)`,
      [`hire-${randomUUID().slice(0, 8)}@orga.test`, expiresIn]
    )
    return row.invitation_id
  }

  const stateOf = (id: string) =>
    service<{ accepted_at: string | null; revoked_at: string | null; expires_at: string }>(
      "select accepted_at, revoked_at, expires_at from public.invitations where id = $1",
      [id]
    ).then((rows) => rows[0])

  it("cannot be dated into the next century", async () => {
    // The ceiling lives in the WITH CHECK, and a WITH CHECK failure RAISES —
    // unlike a USING failure, which matches nothing and commits. The two halves
    // of this policy therefore have to be asserted in two different ways, and
    // the state is read back under service_role either way.
    const id = await mint()
    const message = await expectDenied(
      world.db,
      propertyManager(),
      "update public.invitations set expires_at = now() + interval '100 years' where id = $1",
      [id]
    )
    expect(message, "a bearer credential was handed a hundred-year expiry").toMatch(
      /row-level security/i
    )

    const state = await stateOf(id)
    expect(new Date(state.expires_at).getTime()).toBeLessThan(
      Date.now() + 31 * 24 * 60 * 60 * 1000
    )
  })

  it("cannot be resurrected after it has been revoked", async () => {
    const id = await mint()
    const revoked = await as(
      propertyManager(),
      "update public.invitations set revoked_at = now() where id = $1 returning id",
      [id]
    )
    expect(revoked, "revocation itself stopped working").toHaveLength(1)

    const undone = await as(
      propertyManager(),
      "update public.invitations set revoked_at = null where id = $1 returning id",
      [id]
    )
    expect(undone, "revocation is the response to a leaked token: it has to be final").toHaveLength(0)
    expect((await stateOf(id)).revoked_at).not.toBeNull()
  })

  it("cannot be resurrected after it has been redeemed", async () => {
    const id = await mint()
    await service("update public.invitations set accepted_at = now() where id = $1", [id])

    const undone = await as(
      propertyManager(),
      "update public.invitations set accepted_at = null where id = $1 returning id",
      [id]
    )
    expect(undone, "a one-shot credential was made two-shot").toHaveLength(0)
    expect((await stateOf(id)).accepted_at).not.toBeNull()

    // …and it cannot be reached sideways either: an update that touches some
    // other column of a spent row is refused by the same USING clause.
    const sideways = await as(
      propertyManager(),
      "update public.invitations set email = 'moved@orga.test' where id = $1 returning id",
      [id]
    )
    expect(sideways).toHaveLength(0)
  })

  it("is still shortenable, and still revocable in its final half hour", async () => {
    /**
     * The deliberate asymmetry, asserted so a later "tightening" has to argue
     * with it. create_invitation()'s one-hour FLOOR is a usability guard and is
     * deliberately not carried into the WITH CHECK: a WITH CHECK sees the whole
     * new row, so a floor there would refuse to let the office revoke an
     * invitation during its last hour — the moment revocation matters most.
     */
    const id = await mint()
    const shortened = await as(
      propertyManager(),
      "update public.invitations set expires_at = now() + interval '30 minutes' where id = $1 returning id",
      [id]
    )
    expect(shortened, "shortening an expiry is a revocation by another name").toHaveLength(1)

    const revoked = await as(
      propertyManager(),
      "update public.invitations set revoked_at = now() where id = $1 returning id",
      [id]
    )
    expect(
      revoked,
      "an invitation in its final half hour became unrevocable, which is when revocation matters most"
    ).toHaveLength(1)
  })

  it("still lets the office move a live invitation inside the ceiling", async () => {
    const id = await mint("1 hour")
    const extended = await as(
      propertyManager(),
      "update public.invitations set expires_at = now() + interval '20 days' where id = $1 returning id",
      [id]
    )
    expect(extended, "the ceiling was applied as a freeze").toHaveLength(1)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R6-3 — the three latent entries
// ═══════════════════════════════════════════════════════════════════════════

describe("R6-3: a role grant's trail", () => {
  const roleTrail = (actor: Record<string, unknown>) =>
    as<{ after_json: { product: string; user_id: string; role: string } }>(
      actor,
      `select after_json from public.audit_log
        where org_id = $1 and entity_type = 'user_product_roles'`,
      [world.a.id]
    )

  it("exists, because R6-7 put the table under the trigger", async () => {
    const rows = await service("select id from public.audit_log where entity_type = 'user_product_roles'")
    expect(rows.length).toBeGreaterThan(0)
  })

  it("answers the product on the row, not the reader's best rank anywhere", async () => {
    const daycare = await roleTrail(daycareManager())
    expect(daycare.length).toBeGreaterThan(0)
    expect(
      [...new Set(daycare.map((r) => r.after_json.product))],
      "a manager of one product read the role grants of another"
    ).toEqual(["daycare"])

    const property = await roleTrail(propertyManager())
    expect(property.length).toBeGreaterThan(0)
    expect([...new Set(property.map((r) => r.after_json.product))]).toEqual(["property"])
  })

  it("gives a staff member no slice of the evidence table for being in it", async () => {
    // The deliberate narrowing, and the reason the rule is a CEILING rather than
    // an equality: user_product_roles_self_select hands you your own role row on
    // the base table, and audit_log is the office's record of what the office
    // did — not a per-person feed.
    expect(await roleTrail(propertyStaff())).toHaveLength(0)

    const ownRow = await as(
      propertyStaff(),
      "select id from public.user_product_roles where user_id = $1",
      [world.a.staff.authId]
    )
    expect(ownRow, "the staff member lost sight of their own role, which they should keep").toHaveLength(1)
  })

  it("hands nothing to a role on a product the office never bought", async () => {
    expect(await roleTrail(ghostOwner())).toHaveLength(0)
    expect(await roleTrail(newcomer())).toHaveLength(0)
  })

  it("still reaches the org owner, who is §7's recovery path", async () => {
    const rows = await roleTrail(orgOwner())
    expect([...new Set(rows.map((r) => r.after_json.product))].sort()).toEqual([
      "daycare",
      "gym",
      "property",
    ])
  })
})

describe("R6-3: the two entries that never had a trigger", () => {
  const decides = async (actor: Record<string, unknown>, entityType: string) => {
    const [row] = await as<{ v: boolean }>(
      actor,
      "select app.can_read_audit_entity($1, null) as v",
      [entityType]
    )
    return row.v
  }

  it("keeps a gateway callback at the rung its own table uses: the org owner", async () => {
    // §8.5.1 puts the merchant account behind the Owner alone, and payload_json
    // is whatever the provider sent — payer name, card metadata, billing
    // address. The audit map used to admit a property manager.
    expect(await decides(orgOwner(), "payment_webhook_events")).toBe(true)
    expect(await decides(propertyManager(), "payment_webhook_events")).toBe(false)
    expect(await decides(daycareManager(), "payment_webhook_events")).toBe(false)
    expect(await decides(propertyStaff(), "payment_webhook_events")).toBe(false)

    // And by execution, against a real row.
    await service(
      `insert into public.audit_log (org_id, action, entity_type, entity_id, after_json)
       values ($1, 'payment_webhook_events.created', 'payment_webhook_events', $2,
               '{"payload_json": {"payer": "Khalid Al Rawahi"}}'::jsonb)`,
      [world.a.id, world.a.paymentId]
    )
    const seenByOwner = await as(
      orgOwner(),
      "select id from public.audit_log where org_id = $1 and entity_type = 'payment_webhook_events'",
      [world.a.id]
    )
    expect(seenByOwner).toHaveLength(1)
    const seenByManager = await as(
      propertyManager(),
      "select id from public.audit_log where org_id = $1 and entity_type = 'payment_webhook_events'",
      [world.a.id]
    )
    expect(seenByManager).toHaveLength(0)
  })

  it("closes a notification's trail outright, for everybody", async () => {
    // notifications_self_select is user_id = auth.uid() and nothing else, so
    // there is no rung the trail could sit on that is not "the addressee" — and
    // audit_log is not a per-person feed. The entry is written even though the
    // table carries no trigger, so adding one is not the day this reopens.
    for (const actor of [
      orgOwner(),
      propertyManager(),
      propertyStaff(),
      daycareManager(),
      ghostOwner(),
      newcomer(),
    ]) {
      expect(await decides(actor, "notifications")).toBe(false)
    }
  })

  it("still refuses an entity_type nobody registered, which is what makes the map closed", async () => {
    for (const actor of [orgOwner(), propertyManager(), daycareManager()]) {
      expect(await decides(actor, "gym_sessions")).toBe(false)
    }
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R6-4 — the call-graph walk has to be able to leave its own schema
// ═══════════════════════════════════════════════════════════════════════════

describe("R6-4: 0006's own portal call-graph walk", () => {
  const RELAY = "zz_r6_4_relay"
  const ROOT = "owned_building_ids"

  const definitionOf = (schema: string, name: string) =>
    world.db
      .query<{ def: string }>(
        `select pg_get_functiondef(p.oid) as def
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = $1 and p.proname = $2`,
        [schema, name]
      )
      .then((r) => r.rows[0]?.def)

  it("follows an edge out of app into public, and fails the migration when it lands on the ladder", async () => {
    /**
     * Reconstructed rather than described. A portal root is given ONE extra
     * mention — of a helper in `public` that consults app.has_org_role() — and
     * that is the whole of R5-1b's shape moved one schema over. The mention is a
     * comment, so the function's behaviour is untouched and only the walk can
     * see it: the edge 0006 uses is "the body of A mentions the name of B".
     *
     * Under the old `callee.pronamespace = caller.pronamespace` join the walk
     * could not step out of `app` and this passed cleanly.
     */
    const original = await definitionOf("app", ROOT)
    expect(original, `app.${ROOT}() is gone and this probe rests on it`).toBeDefined()

    let raised: string | null = null
    try {
      await world.db.exec(`
        create or replace function public.${RELAY}() returns boolean
        language sql stable set search_path = public, pg_temp
        as $fn$ select app.has_org_role('owner') $fn$;
        revoke all on function public.${RELAY}() from public, anon, authenticated;
      `)
      const patched = original!.replace(/AS \$function\$/i, `AS $function$\n  -- ${RELAY}\n`)
      expect(patched, "the definition could not be patched, so this proves nothing").not.toBe(original)
      await world.db.exec(patched)

      try {
        await world.db.query("select public.assert_security_invariants()")
      } catch (error) {
        raised = (error as Error).message
      }
    } finally {
      await world.db.exec(original!)
      await world.db.exec(`drop function if exists public.${RELAY}()`)
    }

    expect(
      raised,
      "a portal root reached the org-wide ladder through a helper one schema over and the migration's own assertion did not notice"
    ).toMatch(new RegExp(RELAY))
    expect(raised).toMatch(/portal code path/i)
  })

  it("is clean again, and the reconstruction left nothing behind", async () => {
    await world.db.query("select public.assert_security_invariants()")
    const relay = await definitionOf("public", RELAY)
    expect(relay, "the probe's relay function is still in the schema").toBeUndefined()
    const root = await definitionOf("app", ROOT)
    expect(root).not.toMatch(new RegExp(RELAY))
  })

  it("names both of our schemas and neither of Supabase's", async () => {
    // The other half of the repair: widening the walk to every schema in the
    // cluster would follow proname matches into pg_catalog and walk the entire
    // built-in call graph on every migration.
    const [fn] = await world.db
      .query<{ prosrc: string }>(
        `select p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname = 'assert_security_invariants'`
      )
      .then((r) => r.rows)
    // The comment above the join quotes the old predicate verbatim, so the
    // comments come out before anything is matched — over-approximating is the
    // right direction for the WALK and the wrong one for reading its source.
    const code = fn.prosrc
      .split("\n")
      .filter((line) => !/^\s*--/.test(line))
      .join("\n")
    expect(code).not.toMatch(/callee\.pronamespace\s*=\s*caller\.pronamespace/)
    expect(code).toMatch(/cn\.nspname in \('public', 'app'\)/)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R6-6 — a WITH CHECK is never weaker than its own USING
// ═══════════════════════════════════════════════════════════════════════════

describe("R6-6: the write half of an update policy", () => {
  type Policy = { relname: string; polname: string; qual: string; chk: string }

  const updatePolicies = () =>
    world.db
      .query<Policy>(
        `select c.relname, p.polname,
                coalesce(pg_get_expr(p.polqual, p.polrelid), '') as qual,
                coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') as chk
           from pg_policy p
           join pg_class c on c.oid = p.polrelid
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and p.polcmd in ('w', '*')
          order by 1, 2`
      )
      .then((r) => r.rows)

  /** Every app.* helper an expression calls, which is where a ladder lives. */
  const helpersIn = (expr: string) =>
    new Set([...expr.matchAll(/\bapp\.(\w+)\s*\(/g)].map((m) => m[1]))

  it("is measured against a real set of update policies", async () => {
    const policies = await updatePolicies()
    expect(policies.length).toBeGreaterThan(20)
    expect(policies.filter((p) => p.chk !== "").length).toBeGreaterThan(20)
    // The ten sites the finding names, plus 0044's unit_sale_listings_staff_update
    // and 0059's unit_photos_staff_update and 0060's buyers_staff_update
    // (property-scoped staff updates whose WITH CHECK carries the same ladder),
    // found rather than counted from the list.
    expect(policies.filter((p) => /_staff_update$/.test(p.polname)).length).toBe(13)
  })

  it("carries every ladder its USING clause carries, on every table", async () => {
    /**
     * Derived, so this covers the ten sites R6-6 names and every policy written
     * after them. "The CHECK is unreachable while the USING holds" is a
     * statement about the OTHER policies on the table, not about this one:
     * policies are permissive and OR together, so the day any policy admits a
     * row this one's USING would have refused, the weaker WITH CHECK becomes the
     * widest write path on the table.
     */
    const weaker = (await updatePolicies())
      .filter((p) => p.chk !== "")
      .flatMap((p) => {
        const dropped = [...helpersIn(p.qual)].filter((h) => !helpersIn(p.chk).has(h))
        return dropped.length === 0
          ? []
          : [`${p.relname}.${p.polname} drops ${dropped.sort().join(", ")}`]
      })
    expect(
      weaker,
      "this policy's WITH CHECK is weaker than its own USING, so any other policy that admits a row decides what that row may become"
    ).toEqual([])
  })

  it("really does carry the product ladder at all ten staff sites", async () => {
    // The population guard the rule above needs: a WITH CHECK identical to a
    // USING that names no ladder at all would satisfy the subset test.
    const staff = (await updatePolicies()).filter((p) => /_staff_update$/.test(p.polname))
    // Ten original sites + 0044's unit_sale_listings_staff_update + 0059's
    // unit_photos_staff_update + 0060's buyers_staff_update, each asserted below
    // to carry the property staff ladder in its WITH CHECK.
    expect(staff.length).toBe(13)
    for (const policy of staff) {
      expect(
        policy.chk,
        `${policy.relname}.${policy.polname} no longer names the product ladder in its WITH CHECK`
      ).toMatch(/can_write_product\('property'::product, 'staff'::product_role\)/)
    }
  })

  it("refuses a staff write that fails the ladder, by execution", async () => {
    // The rule above is a catalogue rule, and a catalogue rule can be satisfied
    // by a policy that no longer works. One execution per direction.
    const moved = await as(
      newcomer(),
      "update public.owners set name_en = 'Renamed' where id = $1 returning id",
      [world.a.landlord.entityId]
    )
    expect(moved).toHaveLength(0)

    const allowed = await as(
      propertyStaff(),
      "update public.owners set name_en = 'Khalid Al Rawahi' where id = $1 returning id",
      [world.a.landlord.entityId]
    )
    expect(allowed, "the repair closed the staff write it was not meant to touch").toHaveLength(1)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// R6-7 — the recovery path runs in daylight
// ═══════════════════════════════════════════════════════════════════════════

describe("R6-7: an org owner granting themselves a product role", () => {
  it("is witnessed, which is what R5-1b's argument rested on", async () => {
    /**
     * R5-1b took `or app.has_org_role('owner')` off the portal invitation path,
     * and the reason that was safe is written above
     * app.can_reach_portal_invitation(): the org owner still has a recovery
     * route — grant themselves ('property', 'manager') — and that route was
     * described as running in the open, on a table carrying an audit trigger.
     * The table did not carry one. The move from ZERO property authority to full
     * property authority left no record anywhere that it had happened.
     */
    const trigger = await world.db
      .query<{ n: number }>(
        `select count(*)::int as n from pg_trigger tg
           join pg_proc p on p.oid = tg.tgfoid
          where tg.tgrelid = 'public.user_product_roles'::regclass
            and not tg.tgisinternal and p.proname = 'record_audit_row'`
      )
      .then((r) => r.rows[0])
    expect(Number(trigger.n)).toBeGreaterThan(0)

    const before = (await service("select id from public.audit_log where entity_type = 'user_product_roles'")).length

    const [granted] = await as<{ id: string }>(
      orgOwner(),
      `insert into public.user_product_roles (org_id, user_id, product, role)
       values ($1, $2, 'daycare', 'manager') returning id`,
      [world.a.id, world.a.owner.authId]
    )
    expect(granted.id).toBeTruthy()

    const written = await service<{ action: string; user_id: string | null }>(
      `select action, user_id from public.audit_log
        where entity_type = 'user_product_roles' and entity_id = $1`,
      [granted.id]
    )
    expect(written.map((r) => r.action)).toEqual(["user_product_roles.created"])
    expect(written[0].user_id, "the trail does not say who did it").toBe(world.a.owner.authId)

    const after = (await service("select id from public.audit_log where entity_type = 'user_product_roles'")).length
    expect(after).toBe(before + 1)
  })

  it("witnesses the revocation too, which is the half a manager can perform", async () => {
    // user_product_roles is the one identity table with a delete policy, because
    // revoking a colleague's role is ordinary office work — and a revocation is
    // exactly as worth witnessing as the grant it undoes.
    const [row] = await service<{ id: string }>(
      "select id from public.user_product_roles where user_id = $1 and product = 'daycare'",
      [world.a.owner.authId]
    )
    const deleted = await as(
      orgOwner(),
      "delete from public.user_product_roles where id = $1 returning id",
      [row.id]
    )
    expect(deleted).toHaveLength(1)

    const written = await service<{ action: string }>(
      "select action from public.audit_log where entity_id = $1 order by created_at",
      [row.id]
    )
    expect(written.map((r) => r.action)).toEqual([
      "user_product_roles.created",
      "user_product_roles.purged",
    ])
  })
})
