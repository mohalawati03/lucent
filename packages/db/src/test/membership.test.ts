import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * users.id is a foreign key into auth.users, so it is a client-supplied pointer
 * at an identity that already exists — every landlord and tenant of every other
 * customer, and every platform admin. The old insert policy asked for an org_id
 * and the manager ladder and nothing that tied the identity to an invitation or
 * to the subject's consent, so org A's manager inserted org B's TENANT into org
 * A's users table and then sent that person a notification from inside the
 * product reading "Action required: verify your tenancy", which they read. The
 * victim acquired org A's organisation row and its employee roster on the way in.
 *
 * Membership is now created by ACCEPTING an invitation: a service_role call that
 * matches an unexpired, unrevoked, unaccepted token. Holding the token is the
 * consent, and the token only ever went to the address on the invitation.
 *
 * §11 is the other half of this file: read_only and cancelled mean nothing is
 * editable, and the two notification policies that carried no subscription lock
 * let a user in a read_only office rewrite the title of a notification the
 * office had sent them and then delete their whole history.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const manager = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const owner = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const readOnlyOwner = () => ({
  userId: world.readOnly.owner.authId,
  email: world.readOnly.owner.email,
})

/** A brand new sign-up: an auth identity that belongs to no organisation yet. */
const newIdentity = async (email: string) => {
  const id = randomUUID()
  await world.db.query("insert into auth.users (id, email) values ($1, $2)", [id, email])
  return id
}

const service = <T>(run: (tx: { query: <R = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<R[]> }) => Promise<T>) =>
  asRole(world.db, { role: "service_role" }, run)

describe("minting a user row", () => {
  it("is refused to every client token, at the grant", async () => {
    const victim = world.b.tenant.authId

    for (const actor of [manager(), owner()]) {
      const message = await expectDenied(
        world.db,
        actor,
        "insert into public.users (id, org_id, name, email) values ($1, $2, 'Imported', 'x@orgb.test')",
        [victim, world.a.id]
      )
      expect(message).toMatch(/permission denied/i)
    }

    const rows = await service((tx) =>
      tx.query("select id from public.users where id = $1", [victim])
    )
    expect(rows).toHaveLength(0)
  })

  it("has no insert policy and no insert grant left to fall back on", async () => {
    const [priv] = await service((tx) =>
      tx.query<{ granted: boolean }>(
        "select has_table_privilege('authenticated', 'public.users', 'insert') as granted"
      )
    )
    expect(priv.granted).toBe(false)

    const policies = await service((tx) =>
      tx.query<{ polname: string }>(
        `select polname from pg_policy
          where polrelid = 'public.users'::regclass and polcmd = 'a'`
      )
    )
    expect(policies).toHaveLength(0)
  })

  it("closes the delivery route the attack existed for", async () => {
    // Without a users row in this org there is no addressee, so the notification
    // that carried the phishing message cannot be written either.
    const message = await expectDenied(
      world.db,
      manager(),
      `insert into public.notifications (org_id, user_id, type, title_en, title_ar)
       values ($1, $2, 'system', 'Action required: verify your tenancy', 'مطلوب إجراء')`,
      [world.a.id, world.b.tenant.authId]
    )
    expect(message).toMatch(/row-level security/i)

    const delivered = await service((tx) =>
      tx.query("select id from public.notifications where user_id = $1", [world.b.tenant.authId])
    )
    expect(delivered).toHaveLength(0)
  })
})

describe("accepting an invitation", () => {
  it("is not reachable from a browser token", async () => {
    for (const actor of [manager(), owner(), { role: "anon" as const }]) {
      const message = await expectDenied(
        world.db,
        actor,
        "select public.accept_invitation($1, $2, $3)",
        ["token-hash-orga", world.b.tenant.authId, "Imported"]
      )
      expect(message).toMatch(/permission denied/i)
    }
  })

  it("mints the membership the token was issued for, and no role with it", async () => {
    // R5-1c: the identity that redeems must BE the address the invitation names.
    // This used to be `accepted@orga.test` against an invitation addressed to
    // newhire@orga.test, and it passed — which is the finding in one line.
    const newcomer = await newIdentity("newhire@orga.test")

    const [row] = await service((tx) =>
      tx.query<{ accept_invitation: string }>(
        "select public.accept_invitation($1, $2, $3) as accept_invitation",
        ["token-hash-orga", newcomer, "Amal Al Harthy"]
      )
    )
    expect(row.accept_invitation).toBe(world.a.id)

    const [user] = await service((tx) =>
      tx.query<{ org_id: string; name: string; email: string }>(
        "select org_id, name, email from public.users where id = $1",
        [newcomer]
      )
    )
    expect(user.org_id).toBe(world.a.id)
    expect(user.name).toBe("Amal Al Harthy")
    expect(user.email).toBe("newhire@orga.test")

    // invitations.product records which product the hire was invited FOR — it is
    // what app.can_reach_office_invitation() reads — and accept_invitation()
    // still mints no role from it. Which product this colleague actually works
    // on is a separate decision on the team screen, under the per-product ladder
    // in user_product_roles. Until it is made they sign in and reach nothing.
    const roles = await service((tx) =>
      tx.query("select id from public.user_product_roles where user_id = $1", [newcomer])
    )
    expect(roles).toHaveLength(0)

    const [invitation] = await service((tx) =>
      tx.query<{ accepted_at: string | null }>(
        "select accepted_at from public.invitations where id = $1",
        [world.a.invitationId]
      )
    )
    expect(invitation.accepted_at).not.toBeNull()
  })

  it("refuses the same token a second time", async () => {
    const replayer = await newIdentity("replay@orga.test")

    await expect(
      service((tx) =>
        tx.query("select public.accept_invitation($1, $2, $3)", [
          "token-hash-orga",
          replayer,
          "Replay",
        ])
      )
    ).rejects.toThrow(/no open invitation/i)

    const rows = await service((tx) =>
      tx.query("select id from public.users where id = $1", [replayer])
    )
    expect(rows).toHaveLength(0)
  })

  it("refuses to pull an identity that already works for another office", async () => {
    // Addressed to org A's manager BY NAME, so the email binding in R5-1c is
    // satisfied and the users.org_id check below is the one thing being tested.
    // An invitation to some other address would now stop one step earlier and
    // this test would pass for the wrong reason.
    await service((tx) =>
      tx.query(
        `insert into public.invitations (org_id, email, role, token_hash, expires_at, invited_by)
         values ($1, $3, 'manager', 'token-hash-poach', now() + interval '7 days', $2)`,
        [world.b.id, world.b.owner.authId, world.a.manager.email]
      )
    )

    await expect(
      service((tx) =>
        tx.query("select public.accept_invitation($1, $2, $3)", [
          "token-hash-poach",
          world.a.manager.authId,
          "Poached",
        ])
      )
    ).rejects.toThrow(/already belongs to another organisation/i)

    const [row] = await service((tx) =>
      tx.query<{ org_id: string }>("select org_id from public.users where id = $1", [
        world.a.manager.authId,
      ])
    )
    expect(row.org_id).toBe(world.a.id)
  })

  it("refuses an expired token and a revoked one", async () => {
    await service((tx) =>
      tx.query(
        `insert into public.invitations (org_id, email, role, token_hash, expires_at, invited_by)
         values ($1, 'stale@orga.test', 'staff', 'token-hash-stale', now() - interval '1 day', $2),
                ($1, 'pulled@orga.test', 'staff', 'token-hash-pulled', now() + interval '7 days', $2)`,
        [world.a.id, world.a.owner.authId]
      )
    )
    await service((tx) =>
      tx.query("update public.invitations set revoked_at = now() where token_hash = 'token-hash-pulled'")
    )

    for (const token of ["token-hash-stale", "token-hash-pulled", "token-hash-invented"]) {
      const identity = await newIdentity(`${token}@orga.test`)
      await expect(
        service((tx) =>
          tx.query("select public.accept_invitation($1, $2, $3)", [token, identity, "Nobody"])
        )
      ).rejects.toThrow(/no open invitation/i)
    }
  })

  it("links a portal invitation to its entity instead of minting a colleague", async () => {
    const tenantId = randomUUID()
    await service((tx) =>
      tx.query(
        `insert into public.tenants (id, org_id, name_en, name_ar, phone)
         values ($1, $2, 'Hamed Al Kindi', 'حامد الكندي', '+968 9900 0021')`,
        [tenantId, world.a.id]
      )
    )
    await service((tx) =>
      tx.query(
        `insert into public.invitations (org_id, email, role, linked_entity_id, token_hash, expires_at, invited_by)
         values ($1, 'portal@orga.test', 'tenant_portal', $2, 'token-hash-portal', now() + interval '7 days', $3)`,
        [world.a.id, tenantId, world.a.owner.authId]
      )
    )

    const portalIdentity = await newIdentity("portal@orga.test")
    const [row] = await service((tx) =>
      tx.query<{ accept_invitation: string }>(
        "select public.accept_invitation($1, $2, $3) as accept_invitation",
        ["token-hash-portal", portalIdentity, "Hamed Al Kindi"]
      )
    )
    expect(row.accept_invitation).toBe(world.a.id)

    const [linked] = await service((tx) =>
      tx.query<{ portal_user_id: string }>(
        "select portal_user_id from public.tenants where id = $1",
        [tenantId]
      )
    )
    expect(linked.portal_user_id).toBe(portalIdentity)

    // A portal user is a client of the office, never a member of it.
    const staffRow = await service((tx) =>
      tx.query("select id from public.users where id = $1", [portalIdentity])
    )
    expect(staffRow).toHaveLength(0)
  })
})

describe("a notification in an organisation that may not write", () => {
  const notificationTitle = async (id: string) => {
    const [row] = await service((tx) =>
      tx.query<{ title_en: string }>("select title_en from public.notifications where id = $1", [id])
    )
    return row?.title_en ?? null
  }

  it("cannot be edited in read_only, and marking it read is an edit like any other", async () => {
    const updated = await asRole(world.db, readOnlyOwner(), (tx) =>
      tx.query(
        "update public.notifications set title_en = 'Rewritten', read_at = now() where id = $1 returning id",
        [world.readOnly.notificationId]
      )
    )
    expect(updated).toHaveLength(0)
    expect(await notificationTitle(world.readOnly.notificationId)).toBe("Cheque due tomorrow")
  })

  it("cannot be deleted in read_only, which is how a history disappeared", async () => {
    const deleted = await asRole(world.db, readOnlyOwner(), (tx) =>
      tx.query("delete from public.notifications where org_id = $1 returning id", [world.readOnly.id])
    )
    expect(deleted).toHaveLength(0)

    const survivors = await service((tx) =>
      tx.query("select id from public.notifications where org_id = $1", [world.readOnly.id])
    )
    expect(survivors).toHaveLength(3)
  })

  it("is just as frozen once the subscription is cancelled", async () => {
    await service((tx) =>
      tx.query("update public.organizations set subscription_status = 'cancelled' where id = $1", [
        world.b.id,
      ])
    )

    const cancelledOwner = { userId: world.b.owner.authId, email: world.b.owner.email }

    const updated = await asRole(world.db, cancelledOwner, (tx) =>
      tx.query("update public.notifications set read_at = now() where id = $1 returning id", [
        world.b.notificationId,
      ])
    )
    expect(updated).toHaveLength(0)

    const deleted = await asRole(world.db, cancelledOwner, (tx) =>
      tx.query("delete from public.notifications where id = $1 returning id", [
        world.b.notificationId,
      ])
    )
    expect(deleted).toHaveLength(0)

    // §11 never locks the customer out of reading their own records.
    const readable = await asRole(world.db, cancelledOwner, (tx) =>
      tx.query("select id from public.notifications where id = $1", [world.b.notificationId])
    )
    expect(readable).toHaveLength(1)

    await service((tx) =>
      tx.query("update public.organizations set subscription_status = 'active' where id = $1", [
        world.b.id,
      ])
    )
  })

  it("is still readable and still dismissable while the office is paying", async () => {
    const updated = await asRole(world.db, owner(), (tx) =>
      tx.query("update public.notifications set read_at = now() where id = $1 returning id", [
        world.a.notificationId,
      ])
    )
    expect(updated).toHaveLength(1)

    const deleted = await asRole(world.db, owner(), (tx) =>
      tx.query("delete from public.notifications where id = $1 returning id", [
        world.a.notificationId,
      ])
    )
    expect(deleted).toHaveLength(1)
  })
})
