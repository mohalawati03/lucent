import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * Who recorded this payment, who uploaded this document, who removed this row,
 * who granted this role. Every one of those columns was an ordinary
 * client-writable field with no validation, so a staff member recorded a payment
 * attributed to the org OWNER and the receipt the office printed and handed to
 * the tenant carried the owner's name as the person who took the money.
 * Attribution nobody can forge is the whole reason §14 rule 6 exists.
 *
 * The other half of that rule is the audit log itself. Its insert policy used to
 * open on a GUC — current_setting('app.audit_trigger') — that the trigger raised
 * while it wrote, which is a password written in the source: any client can call
 * set_config. What replaces it cannot be asserted by a session at all.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const staff = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const manager = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const owner = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const platformAdmin = () => ({
  userId: world.platformAdmin.authId,
  email: world.platformAdmin.email,
  claims: { app_metadata: { lucent_platform_admin: true } },
})

const service = <T>(
  run: (tx: {
    query: <R = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<R[]>
  }) => Promise<T>
) => asRole(world.db, { role: "service_role" }, run)

describe("who took the money", () => {
  it("cannot be chosen by the caller: received_by is off the write grant", async () => {
    const message = await expectDenied(
      world.db,
      staff(),
      `insert into public.payments (org_id, contract_id, amount_baisa, method, received_by)
       values ($1, $2, 100000, 'cash', $3)`,
      [world.a.id, world.a.contractId, world.a.owner.authId]
    )
    expect(message).toMatch(/permission denied/i)
  })

  it("is stamped from the session instead, which is what the receipt prints", async () => {
    const [payment] = await asRole(world.db, staff(), (tx) =>
      tx.query<{ id: string; received_by: string }>(
        `insert into public.payments (org_id, contract_id, amount_baisa, method)
         values ($1, $2, 100000, 'cash') returning id, received_by`,
        [world.a.id, world.a.contractId]
      )
    )
    expect(payment.received_by).toBe(world.a.staff.authId)
  })

  it("still belongs to whoever the seed says, because a server job is not a client", async () => {
    // The fixture wrote this row under service_role naming the staff member. An
    // import, a migration and the seed all write history that legitimately
    // belongs to somebody who is not the caller, so the trigger stands down.
    const [row] = await service((tx) =>
      tx.query<{ received_by: string }>("select received_by from public.payments where id = $1", [
        world.a.paymentId,
      ])
    )
    expect(row.received_by).toBe(world.a.staff.authId)
  })
})

describe("who uploaded this document", () => {
  it("is refused loudly when the caller names somebody else", async () => {
    // uploaded_by is on the write grant — the app names it — so this is the case
    // where the trigger, not the grant, is the lock. Silently correcting it would
    // hide the attempt.
    const message = await expectDenied(
      world.db,
      staff(),
      `insert into public.documents (org_id, entity_type, entity_id, file_url, file_name, category, uploaded_by)
       values ($1, 'contract', $2, 'https://files.test/orga/forged.pdf', 'forged.pdf', 'other', $3)`,
      [world.a.id, world.a.contractId, world.a.owner.authId]
    )
    expect(message).toMatch(/recorded from the session/i)

    const rows = await service((tx) =>
      tx.query("select id from public.documents where file_name = 'forged.pdf'")
    )
    expect(rows).toHaveLength(0)
  })

  it("is stamped when the caller leaves it out, and accepted when it is their own", async () => {
    const [stamped] = await asRole(world.db, staff(), (tx) =>
      tx.query<{ id: string; uploaded_by: string }>(
        `insert into public.documents (org_id, entity_type, entity_id, file_url, file_name, category)
         values ($1, 'contract', $2, 'https://files.test/orga/receipt.pdf', 'receipt.pdf', 'other')
         returning id, uploaded_by`,
        [world.a.id, world.a.contractId]
      )
    )
    expect(stamped.uploaded_by).toBe(world.a.staff.authId)

    const [named] = await asRole(world.db, staff(), (tx) =>
      tx.query<{ uploaded_by: string }>(
        `insert into public.documents (org_id, entity_type, entity_id, file_url, file_name, category, uploaded_by)
         values ($1, 'contract', $2, 'https://files.test/orga/own.pdf', 'own.pdf', 'other', $3)
         returning uploaded_by`,
        [world.a.id, world.a.contractId, world.a.staff.authId]
      )
    )
    expect(named.uploaded_by).toBe(world.a.staff.authId)

    const message = await expectDenied(
      world.db,
      manager(),
      "update public.documents set uploaded_by = $2 where id = $1",
      [stamped.id, world.a.manager.authId]
    )
    expect(message).toMatch(/recorded once/i)
  })
})

describe("who granted this role and who sent this invitation", () => {
  it("are both off the write grant", async () => {
    const granted = await expectDenied(
      world.db,
      manager(),
      `insert into public.user_product_roles (org_id, user_id, product, role, granted_by)
       values ($1, $2, 'property', 'staff', $3)`,
      [world.a.id, world.a.staff.authId, world.a.owner.authId]
    )
    expect(granted).toMatch(/permission denied/i)

    const invited = await expectDenied(
      world.db,
      manager(),
      `insert into public.invitations (org_id, email, role, token_hash, expires_at, invited_by)
       values ($1, 'forged@orga.test', 'staff', 'token-hash-forged', now() + interval '7 days', $2)`,
      [world.a.id, world.a.owner.authId]
    )
    expect(invited).toMatch(/permission denied/i)
  })

  it("are stamped from the session when the office does the real thing", async () => {
    // R5-1a moved minting into public.create_invitation(): token_hash is off the
    // client INSERT grant and the column is `not null`, so there is no longer a
    // direct insert to attribute. The trigger still has to fire, and it does —
    // the function is SECURITY DEFINER, so current_user is the owner, but
    // app.attribution_is_client() also reads auth.role() from the JWT and either
    // signal saying "client" arms it.
    const [minted] = await asRole(world.db, manager(), (tx) =>
      tx.query<{ invitation_id: string }>(
        "select invitation_id from public.create_invitation('staff', 'realhire@orga.test', 'property')"
      )
    )
    const [invitation] = await service((tx) =>
      tx.query<{ invited_by: string }>(
        "select invited_by from public.invitations where id = $1",
        [minted.invitation_id]
      )
    )
    expect(invitation.invited_by).toBe(world.a.manager.authId)

    const [role] = await asRole(world.db, owner(), (tx) =>
      tx.query<{ granted_by: string }>(
        `insert into public.user_product_roles (org_id, user_id, product, role)
         values ($1, $2, 'daycare', 'staff') returning granted_by`,
        [world.a.id, world.a.staff.authId]
      )
    )
    expect(role.granted_by).toBe(world.a.owner.authId)
  })
})

describe("who removed this row", () => {
  const tenantId = () => world.a.tenant.entityId

  const readTenant = async () => {
    const [row] = await service((tx) =>
      tx.query<{ deleted_at: string | null; deleted_by: string | null }>(
        "select deleted_at, deleted_by from public.tenants where id = $1",
        [tenantId()]
      )
    )
    return row
  }

  it("cannot be somebody the session is not", async () => {
    const message = await expectDenied(
      world.db,
      manager(),
      "update public.tenants set deleted_at = now(), deleted_by = $2 where id = $1",
      [tenantId(), world.a.staff.authId]
    )
    expect(message).toMatch(/names the session that removed the row/i)
    expect((await readTenant()).deleted_at).toBeNull()
  })

  it("is stamped, frozen while the row stays gone, and cleared by a restore", async () => {
    await asRole(world.db, manager(), (tx) =>
      tx.query("update public.tenants set deleted_at = now() where id = $1 returning id", [
        tenantId(),
      ])
    )
    expect((await readTenant()).deleted_by).toBe(world.a.manager.authId)

    // Editing an already-removed row does not re-attribute the removal.
    await asRole(world.db, owner(), (tx) =>
      tx.query("update public.tenants set employer = 'Petroleum Development Oman' where id = $1 returning id", [
        tenantId(),
      ])
    )
    expect((await readTenant()).deleted_by).toBe(world.a.manager.authId)

    await asRole(world.db, manager(), (tx) =>
      tx.query("update public.tenants set deleted_at = null where id = $1 returning id", [tenantId()])
    )
    const restored = await readTenant()
    expect(restored.deleted_at).toBeNull()
    expect(restored.deleted_by).toBeNull()
  })
})

describe("the audit trigger's own flag", () => {
  it("is gone, so no policy can pick it up again", async () => {
    const rows = await service((tx) =>
      tx.query<{ proname: string }>(
        `select p.proname from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'app' and p.proname = 'in_audit_trigger'`
      )
    )
    expect(rows).toHaveLength(0)
  })

  it("opens nothing when a client raises it by hand", async () => {
    // Raised and used inside ONE transaction, which is how the trigger used to
    // do it and the only way a session-local GUC could ever have helped.
    const forgeUnder = async (actor: { userId: string; email: string; claims?: Record<string, unknown> }) => {
      try {
        await asRole(world.db, actor, async (tx) => {
          await tx.query("select set_config('app.audit_trigger', 'on', true)")
          await tx.query(
            `insert into public.audit_log (org_id, user_id, action, entity_type, entity_id)
             values ($1, $2, 'platform_support_session_started', 'organization', $1)`,
            [world.a.id, actor.userId]
          )
        })
      } catch (error) {
        return (error as Error).message
      }
      throw new Error("the forged support-session row was accepted")
    }

    for (const actor of [staff(), manager(), owner(), platformAdmin()]) {
      expect(await forgeUnder(actor)).toMatch(/permission denied/i)
    }

    const forged = await service((tx) =>
      tx.query("select id from public.audit_log where action = 'platform_support_session_started'")
    )
    expect(forged).toHaveLength(0)
  })

  it("has been replaced by something no session can assert", async () => {
    // current_user inside a SECURITY DEFINER function is the function's owner,
    // and no PostgREST role can reach it: anon, authenticated and service_role
    // are all NOLOGIN NOINHERIT and none is a member of the owner.
    const [row] = await asRole(world.db, manager(), (tx) =>
      tx.query<{ acting: boolean }>(
        `select app.acting_as_table_owner('public.audit_log'::regclass) as acting`
      )
    )
    expect(row.acting).toBe(false)

    const [afterSetting] = await asRole(world.db, manager(), (tx) =>
      tx.query<{ acting: boolean }>(
        `select set_config('app.audit_trigger', 'on', true),
                app.acting_as_table_owner('public.audit_log'::regclass) as acting`
      )
    )
    expect(afterSetting.acting).toBe(false)

    // The claim underneath it, read from the catalogue rather than attempted:
    // this harness opens its connection as a superuser and simulates each role
    // with `set local role`, so a `set role` here would prove something about
    // the harness and nothing about PostgREST. What holds in both is that no
    // PostgREST role is a member of the role that owns audit_log, and none of
    // them inherits or can log in.
    const members = await service((tx) =>
      tx.query<{ rolname: string }>(
        `select r.rolname
           from pg_roles r
          where r.rolname in ('anon', 'authenticated', 'service_role')
            and (pg_has_role(r.rolname,
                             (select c.relowner from pg_class c
                               where c.oid = 'public.audit_log'::regclass),
                             'member')
                 or r.rolinherit
                 or r.rolcanlogin)`
      )
    )
    expect(members).toHaveLength(0)
  })

  it("was never what made the real trail work", async () => {
    const [payment] = await asRole(world.db, staff(), (tx) =>
      tx.query<{ id: string }>(
        `insert into public.payments (org_id, contract_id, amount_baisa, method)
         values ($1, $2, 55000, 'cash') returning id`,
        [world.a.id, world.a.contractId]
      )
    )

    const trail = await asRole(world.db, manager(), (tx) =>
      tx.query<{ action: string; user_id: string }>(
        "select action, user_id from public.audit_log where entity_id = $1",
        [payment.id]
      )
    )
    expect(trail).toHaveLength(1)
    expect(trail[0].action).toBe("payments.created")
    expect(trail[0].user_id).toBe(world.a.staff.authId)
  })
})

/**
 * §15 asks the trail to record where the write came from, and both columns sat
 * at 0 of 17 rows because nothing supplied them. They are read from the request
 * headers PostgREST publishes, which is the only request context a trigger sees.
 *
 * The contract these assertions pin down is what NULL means: the write did not
 * arrive over HTTP through the gateway. It never means "an HTTP request whose
 * metadata we forgot to record".
 */
describe("where the write came from", () => {
  const trailFor = async (paymentId: string) => {
    const [row] = await service((tx) =>
      tx.query<{ ip_address: string | null; user_agent: string | null }>(
        "select ip_address, user_agent from public.audit_log where entity_id = $1",
        [paymentId]
      )
    )
    return row
  }

  /** One transaction: request.headers is transaction-local, like the claims. */
  const payWithHeaders = async (headers: string | null, amount: number) =>
    asRole(world.db, staff(), async (tx) => {
      if (headers !== null) {
        await tx.query("select set_config('request.headers', $1, true)", [headers])
      }
      const [row] = await tx.query<{ id: string }>(
        `insert into public.payments (org_id, contract_id, amount_baisa, method)
         values ($1, $2, $3, 'cash') returning id`,
        [world.a.id, world.a.contractId, amount]
      )
      return row.id
    })

  it("takes the client's address from the gateway's own header, not the chain", async () => {
    const id = await payWithHeaders(
      '{"x-forwarded-for": "82.178.1.5, 10.0.0.1", "user-agent": "Mozilla/5.0 Lucent"}',
      11000
    )
    const row = await trailFor(id)
    expect(row.ip_address).toBe("82.178.1.5")
    expect(row.user_agent).toBe("Mozilla/5.0 Lucent")
  })

  it("prefers x-real-ip, which is the one the client cannot set from outside", async () => {
    const id = await payWithHeaders(
      '{"x-real-ip": "185.20.4.9", "x-forwarded-for": "1.2.3.4", "user-agent": "curl/8"}',
      12000
    )
    expect((await trailFor(id)).ip_address).toBe("185.20.4.9")
  })

  it("records nothing rather than failing the write it is only there to witness", async () => {
    const malformed = await payWithHeaders(
      '{"x-forwarded-for": "not-an-address", "user-agent": "curl/8"}',
      13000
    )
    const row = await trailFor(malformed)
    expect(row.ip_address).toBeNull()
    expect(row.user_agent).toBe("curl/8")

    const junk = await payWithHeaders("this is not json", 14000)
    const junkRow = await trailFor(junk)
    expect(junkRow.ip_address).toBeNull()
    expect(junkRow.user_agent).toBeNull()
  })

  it("leaves both columns null when the write did not come over HTTP", async () => {
    const [seeded] = await service((tx) =>
      tx.query<{ ip_address: string | null; user_agent: string | null }>(
        "select ip_address, user_agent from public.audit_log where entity_id = $1",
        [world.a.contractId]
      )
    )
    expect(seeded.ip_address).toBeNull()
    expect(seeded.user_agent).toBeNull()
  })
})

describe("the environment the definer helpers assume", () => {
  it("is asserted rather than hoped for, because every read count depends on it", async () => {
    // Every app.* helper is security definer and every view in 0006 and 0007 is
    // security_invoker = false, so both run as the role that owns them and both
    // are correct only while that role bypasses row security. FORCE covers the
    // other environment; the migration fails outright if it is neither.
    const [row] = await service((tx) =>
      tx.query<{ bypasses: boolean }>(
        `select (r.rolsuper or r.rolbypassrls) as bypasses
           from pg_class c
           join pg_roles r on r.oid = c.relowner
          where c.oid = 'public.audit_log'::regclass`
      )
    )
    expect(row.bypasses).toBe(true)
  })

  it("forces row security anyway, so the other environment is covered too", async () => {
    const rows = await service((tx) =>
      tx.query<{ relname: string }>(
        `select c.relname
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public'
            and c.relkind in ('r', 'p')
            and not c.relforcerowsecurity`
      )
    )
    expect(rows).toEqual([])
  })
})
