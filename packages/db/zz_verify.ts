/**
 * SCRATCH — round-six verification probe. Deleted before reporting.
 *
 * Re-runs the R6-1 and R6-2 exploits against the current migrations, confirms
 * R6-3..R6-7 by execution, and mutation-tests the derived invariant in-process.
 */
import { asRole } from "./src/migrations.ts"
import { createWorld, addSecondProduct } from "./src/test/world.ts"

let pass = 0
let fail = 0
const failures: string[] = []

const ok = (label: string, condition: boolean, detail = "") => {
  if (condition) {
    pass++
    console.log(`  PASS  ${label}${detail ? `  — ${detail}` : ""}`)
  } else {
    fail++
    failures.push(label)
    console.log(`  FAIL  ${label}${detail ? `  — ${detail}` : ""}`)
  }
}

const section = (title: string) => console.log(`\n### ${title}`)

const world = await createWorld()
const cross = await addSecondProduct(world)
const db = world.db
const A = world.a

const svc = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole<R[]>(db, { role: "service_role" }, (tx) => tx.query<R>(sql, params))

const as = <R = Record<string, unknown>>(
  actor: Record<string, unknown>,
  sql: string,
  params: unknown[] = []
) => asRole<R[]>(db, actor as never, (tx) => tx.query<R>(sql, params))

/** Run a statement and report whether the server raised, and with what. */
const attempt = async (
  actor: Record<string, unknown>,
  sql: string,
  params: unknown[] = []
): Promise<{ raised: string | null }> => {
  try {
    await as(actor, sql, params)
    return { raised: null }
  } catch (error) {
    return { raised: (error as Error).message }
  }
}

const mgr = { userId: A.manager.authId, email: A.manager.email }
const owner = { userId: A.owner.authId, email: A.owner.email }
const staff = { userId: A.staff.authId, email: A.staff.email }
const daycare = { userId: cross.daycareManager.authId, email: cross.daycareManager.email }
const ghost = { userId: cross.ghostOwner.authId, email: cross.ghostOwner.email }

// ══════════════════════════════════════════════════════════════════════════
section("fixture: real invitations of every shape, written through the trigger")

const invIds = {
  ownerPortal: crypto.randomUUID(),
  tenantPortal: crypto.randomUUID(),
  officeProperty: crypto.randomUUID(),
  spent: crypto.randomUUID(),
  revoked: crypto.randomUUID(),
  live: crypto.randomUUID(),
  liveTwo: crypto.randomUUID(),
  expiringSoon: crypto.randomUUID(),
}

await svc(
  `insert into public.invitations
     (id, org_id, email, phone, role, product, linked_entity_id, token_hash, expires_at, accepted_at, revoked_at)
   values
     ($1,  $9, 'landlord.invite@orga.test', '+96890000001', 'owner_portal',  'property', $10, 'h_ownerportal', now() + interval '7 days', null, null),
     ($2,  $9, 'tenant.invite@orga.test',   '+96890000002', 'tenant_portal', 'property', $11, 'h_tenantportal', now() + interval '7 days', null, null),
     ($3,  $9, 'newhire@orga.test',         '+96890000003', 'manager',       'property', null, 'h_office',      now() + interval '7 days', null, null),
     ($4,  $9, 'spent@orga.test',           '+96890000004', 'manager',       'property', null, 'h_spent',       now() + interval '7 days', now() - interval '1 day', null),
     ($5,  $9, 'revoked@orga.test',         '+96890000005', 'manager',       'property', null, 'h_revoked',     now() + interval '7 days', null, now() - interval '1 day'),
     ($6,  $9, 'live@orga.test',            '+96890000006', 'manager',       'property', null, 'h_live',        now() + interval '7 days', null, null),
     ($7,  $9, 'livetwo@orga.test',         '+96890000007', 'manager',       'property', null, 'h_livetwo',     now() + interval '7 days', null, null),
     ($8,  $9, 'soon@orga.test',            '+96890000008', 'manager',       'property', null, 'h_soon',        now() + interval '30 minutes', null, null)`,
  [
    invIds.ownerPortal,
    invIds.tenantPortal,
    invIds.officeProperty,
    invIds.spent,
    invIds.revoked,
    invIds.live,
    invIds.liveTwo,
    invIds.expiringSoon,
    A.id,
    A.landlord.entityId,
    A.tenant.entityId,
  ]
)

const invAudit = await svc<{ n: number }>(
  "select count(*)::int as n from public.audit_log where entity_type = 'invitations'"
)
ok(
  "the invitation trail is populated (otherwise every denial below is vacuous)",
  Number(invAudit[0].n) >= 8,
  `${invAudit[0].n} audit_log rows of entity_type='invitations'`
)

const payloadCheck = await svc<{ n: number }>(
  `select count(*)::int as n from public.audit_log
    where entity_type = 'invitations'
      and after_json ->> 'email' is not null
      and after_json ->> 'phone' is not null`
)
ok(
  "…and those rows really carry email and phone in after_json",
  Number(payloadCheck[0].n) >= 8,
  `${payloadCheck[0].n} rows carry both`
)

const linked = await svc<{ n: number }>(
  `select count(*)::int as n from public.audit_log
    where entity_type = 'invitations' and after_json ->> 'linked_entity_id' is not null`
)
ok(
  "…and the two portal invitations carry linked_entity_id",
  Number(linked[0].n) >= 2,
  `${linked[0].n} rows`
)

// ══════════════════════════════════════════════════════════════════════════
section("R6-1 — the ('daycare','manager') exploit, re-run")

// It must not pass merely by the actor not ranking anywhere.
const daycareRanks = await as<{ mgr: boolean; prop: boolean }>(
  daycare,
  "select app.has_org_role('manager') as mgr, app.has_product_role('property','manager') as prop"
)
ok(
  "the daycare manager DOES satisfy has_org_role('manager') — the old gate",
  daycareRanks[0].mgr === true,
  `has_org_role('manager') = ${daycareRanks[0].mgr}`
)
ok(
  "…and holds no property role, so the exploit is a real cross-product reach",
  daycareRanks[0].prop === false,
  `has_product_role('property','manager') = ${daycareRanks[0].prop}`
)

const daycareSeesInvites = await as<{
  email: string
  phone: string
  linked_entity_id: string
}>(
  daycare,
  `select after_json ->> 'email' as email,
          after_json ->> 'phone' as phone,
          after_json ->> 'linked_entity_id' as linked_entity_id
     from public.audit_log
    where entity_type = 'invitations'`
)
ok(
  "a daycare manager reads NO landlord/tenant email, phone or linked_entity_id out of audit_log",
  daycareSeesInvites.length === 0,
  `${daycareSeesInvites.length} rows returned; sample=${JSON.stringify(daycareSeesInvites.slice(0, 2))}`
)

const mgrSeesInvites = await as<{ email: string; phone: string; linked_entity_id: string }>(
  mgr,
  `select after_json ->> 'email' as email,
          after_json ->> 'phone' as phone,
          after_json ->> 'linked_entity_id' as linked_entity_id
     from public.audit_log
    where entity_type = 'invitations'`
)
ok(
  "…while the PROPERTY manager still can (the fix is not a blanket close)",
  mgrSeesInvites.length >= 8,
  `${mgrSeesInvites.length} rows`
)
ok(
  "…including the owner_portal invitation's linked_entity_id",
  mgrSeesInvites.some((r) => r.linked_entity_id === A.landlord.entityId),
  "landlord entity id present in the property manager's view"
)

const ghostSeesInvites = await as(
  ghost,
  "select id from public.audit_log where entity_type = 'invitations'"
)
ok(
  "the ('gym','owner') ghost — who ranks as nothing — reads none",
  ghostSeesInvites.length === 0,
  `${ghostSeesInvites.length} rows`
)

// ══════════════════════════════════════════════════════════════════════════
section("R6-2 — a spent invitation is finished, and expiry has a ceiling")

// Denials asserted WITHOUT returning: RETURNING re-applies the SELECT policy.
await as(
  mgr,
  "update public.invitations set accepted_at = null, revoked_at = null where id = $1",
  [invIds.spent]
)
const spentAfter = await svc<{ accepted_at: string | null }>(
  "select accepted_at from public.invitations where id = $1",
  [invIds.spent]
)
ok(
  "a manager CANNOT clear accepted_at and redeem a spent token again",
  spentAfter[0].accepted_at !== null,
  `accepted_at under service_role is still ${spentAfter[0].accepted_at}`
)

await as(mgr, "update public.invitations set revoked_at = null where id = $1", [
  invIds.revoked,
])
const revokedAfter = await svc<{ revoked_at: string | null }>(
  "select revoked_at from public.invitations where id = $1",
  [invIds.revoked]
)
ok(
  "…and CANNOT un-revoke a revoked invitation (revocation is terminal)",
  revokedAfter[0].revoked_at !== null,
  `revoked_at under service_role is still ${revokedAfter[0].revoked_at}`
)

// A WITH CHECK failure RAISES, where a USING failure silently matches nothing.
const yearBound = await attempt(
  mgr,
  "update public.invitations set expires_at = now() + interval '100 years' where id = $1",
  [invIds.live]
)
ok(
  "a manager CANNOT push expires_at beyond the 30-day bound",
  yearBound.raised !== null && /row-level security|violates/i.test(yearBound.raised),
  `server said: ${yearBound.raised?.split("\n")[0] ?? "nothing — it succeeded"}`
)
const liveExpiry = await svc<{ far: boolean }>(
  "select expires_at > now() + interval '30 days' as far from public.invitations where id = $1",
  [invIds.live]
)
ok(
  "…confirmed under service_role: the row was not moved",
  liveExpiry[0].far === false,
  `expires_at beyond 30 days = ${liveExpiry[0].far}`
)

const justOver = await attempt(
  mgr,
  "update public.invitations set expires_at = now() + interval '31 days' where id = $1",
  [invIds.live]
)
ok(
  "…and the bound bites just past 30 days, not only at absurd values",
  justOver.raised !== null,
  `server said: ${justOver.raised?.split("\n")[0] ?? "nothing — it succeeded"}`
)

// Positive controls: the office must still be able to do its job.
const revokeLive = await attempt(
  mgr,
  "update public.invitations set revoked_at = now() where id = $1",
  [invIds.live]
)
const revokedNow = await svc<{ revoked_at: string | null }>(
  "select revoked_at from public.invitations where id = $1",
  [invIds.live]
)
ok(
  "positive control: revoking a LIVE invitation still works",
  revokeLive.raised === null && revokedNow[0].revoked_at !== null,
  `raised=${revokeLive.raised === null ? "null" : revokeLive.raised.split("\n")[0]}, revoked_at set=${revokedNow[0].revoked_at !== null}`
)

const shorten = await attempt(
  mgr,
  "update public.invitations set expires_at = now() + interval '1 day' where id = $1",
  [invIds.liveTwo]
)
ok(
  "positive control: SHORTENING an expiry still works (revocation by another name)",
  shorten.raised === null,
  `raised=${shorten.raised === null ? "null" : shorten.raised.split("\n")[0]}`
)

// The deliberate no-floor case: revoking during the final half hour.
const lateRevoke = await attempt(
  mgr,
  "update public.invitations set revoked_at = now() where id = $1",
  [invIds.expiringSoon]
)
const lateRevoked = await svc<{ revoked_at: string | null }>(
  "select revoked_at from public.invitations where id = $1",
  [invIds.expiringSoon]
)
ok(
  "positive control: revoking in the FINAL 30 MINUTES works (why the floor was omitted)",
  lateRevoke.raised === null && lateRevoked[0].revoked_at !== null,
  `raised=${lateRevoke.raised === null ? "null" : lateRevoke.raised.split("\n")[0]}`
)

// ══════════════════════════════════════════════════════════════════════════
section("R6-3 — the three latent ladders")

const uprAudit = await svc<{ n: number }>(
  "select count(*)::int as n from public.audit_log where entity_type = 'user_product_roles'"
)
ok(
  "user_product_roles now carries an audit trail at all (R6-7's trigger)",
  Number(uprAudit[0].n) > 0,
  `${uprAudit[0].n} rows`
)

const daycareUpr = await svc<{ n: number }>(
  `select count(*)::int as n from public.audit_log
    where entity_type = 'user_product_roles' and after_json ->> 'product' = 'property'`
)
const daycareSeesUpr = await as<{ product: string }>(
  daycare,
  `select after_json ->> 'product' as product from public.audit_log
    where entity_type = 'user_product_roles'`
)
ok(
  "a daycare manager reads NO 'property' role grants out of the trail",
  daycareSeesUpr.every((r) => r.product !== "property"),
  `${daycareUpr[0].n} property-role audit rows exist; daycare manager sees products ${JSON.stringify([...new Set(daycareSeesUpr.map((r) => r.product))])}`
)

const staffSeesUpr = await as(
  staff,
  "select id from public.audit_log where entity_type = 'user_product_roles'"
)
ok(
  "property STAFF reads none — the ceiling, not the equality (subject excluded)",
  staffSeesUpr.length === 0,
  `${staffSeesUpr.length} rows`
)

const ghostSeesUpr = await as(
  ghost,
  "select id from public.audit_log where entity_type = 'user_product_roles'"
)
ok(
  "the ghost owner reads none of the role trail either",
  ghostSeesUpr.length === 0,
  `${ghostSeesUpr.length} rows`
)

const branches = await as<{
  notif: boolean
  webhook: boolean
}>(
  mgr,
  `select app.can_read_audit_entity('notifications', '{}'::jsonb) as notif,
          app.can_read_audit_entity('payment_webhook_events', '{}'::jsonb) as webhook`
)
ok(
  "notifications is closed outright for a property manager",
  branches[0].notif === false,
  `can_read_audit_entity('notifications', …) = ${branches[0].notif}`
)
ok(
  "payment_webhook_events is no longer on the property-manager branch",
  branches[0].webhook === false,
  `manager: can_read_audit_entity('payment_webhook_events', …) = ${branches[0].webhook}`
)
const ownerWebhook = await as<{ webhook: boolean; notif: boolean }>(
  owner,
  `select app.can_read_audit_entity('payment_webhook_events', '{}'::jsonb) as webhook,
          app.can_read_audit_entity('notifications', '{}'::jsonb) as notif`
)
ok(
  "…it moved to the ORG OWNER, and did not simply vanish",
  ownerWebhook[0].webhook === true,
  `owner: can_read_audit_entity('payment_webhook_events', …) = ${ownerWebhook[0].webhook}`
)
ok(
  "…and notifications is closed even to the org owner",
  ownerWebhook[0].notif === false,
  `owner: can_read_audit_entity('notifications', …) = ${ownerWebhook[0].notif}`
)

const nullPayload = await as<{ inv: boolean; upr: boolean }>(
  mgr,
  `select app.can_read_audit_entity('invitations', null) as inv,
          app.can_read_audit_entity('user_product_roles', null) as upr`
)
ok(
  "a row naming a base table but carrying no payload is unreadable",
  nullPayload[0].inv === false && nullPayload[0].upr === false,
  `invitations=${nullPayload[0].inv}, user_product_roles=${nullPayload[0].upr}`
)

const arity = await svc<{ sig: string }>(
  `select p.oid::regprocedure::text as sig from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.proname = 'can_read_audit_entity'`
)
ok(
  "the single-argument overload is gone (no stale signature a policy could bind)",
  arity.length === 1 && arity[0].sig.includes("jsonb"),
  `signatures: ${arity.map((r) => r.sig).join(", ")}`
)

// ══════════════════════════════════════════════════════════════════════════
section("R6-4 — the call-graph walk can leave its own schema")

const originalRoot = (
  await svc<{ def: string }>(
    `select pg_get_functiondef(p.oid) as def from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'app' and p.proname = 'owned_building_ids'`
  )
)[0].def

try {
  // A relay in `public` — the ordinary place for a helper that reads a public
  // table — that consults the org-wide ladder.
  await db.exec(`
    create or replace function public.zz_relay(p_org uuid) returns boolean
    language sql stable as $fn$ select app.has_org_role('manager') $fn$;
  `)
  // …named from a portal root, exactly as R6-4 describes.
  await db.exec(originalRoot.replace("$function$\n", "$function$\n  -- reaches zz_relay\n"))

  const walkNow = await attempt({ role: "service_role" }, "select public.assert_security_invariants()")
  // service_role has no execute grant, so run it on the owner connection.
  const raisedCross = await (async () => {
    try {
      await db.exec("select public.assert_security_invariants()")
      return null
    } catch (e) {
      return (e as Error).message
    }
  })()
  ok(
    "the cross-schema walk CATCHES a portal root routed through a public relay",
    raisedCross !== null && /zz_relay/.test(raisedCross),
    `server said: ${raisedCross?.split("\n")[0] ?? "nothing — it passed"}`
  )
  void walkNow

  // Negative control: the pre-fix same-schema join finds nothing here.
  const sameSchema = await svc<{ found: string | null }>(`
    with recursive roots as (
      select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'app' and p.proname = 'owned_building_ids'
    ), reached as (
      select oid from roots
      union
      select callee.oid from reached r
        join pg_proc caller on caller.oid = r.oid
        join pg_proc callee on callee.oid <> caller.oid
                           and callee.pronamespace = caller.pronamespace
       where caller.prosrc ~ ('\\m' || callee.proname || '\\M')
    )
    select string_agg(p.oid::regprocedure::text, ', ') as found
      from reached x join pg_proc p on p.oid = x.oid
     where p.prosrc ~ '\\m(has_org_role|max_org_role)\\M'
  `)
  ok(
    "…negative control: the OLD same-schema join finds nothing on the same database",
    sameSchema[0].found === null,
    `old walk found: ${sameSchema[0].found ?? "null"}`
  )
} finally {
  await db.exec(originalRoot)
  await db.exec("drop function if exists public.zz_relay(uuid)")
}

const restored = await (async () => {
  try {
    await db.exec("select public.assert_security_invariants()")
    return null
  } catch (e) {
    return (e as Error).message
  }
})()
ok(
  "…and the schema is clean again once the relay is removed",
  restored === null,
  `assert_security_invariants() raised: ${restored ?? "null"}`
)

// ══════════════════════════════════════════════════════════════════════════
section("R6-5 — nothing in schema `app` is reachable by a client role")

const appProbe = async (setup: string, teardown: string, label: string) => {
  try {
    await db.exec(setup)
    let raised: string | null = null
    try {
      await db.exec("select public.assert_security_invariants()")
    } catch (e) {
      raised = (e as Error).message
    }
    return { label, raised }
  } finally {
    await db.exec(teardown)
  }
}

// RLS is enabled and FORCED on the scratch tables so the unrelated
// "tables without forced row level security" check cannot fire first and mask
// the app-schema check this section is actually about.
const tableWide = await appProbe(
  `create table app.zz_shadow (id uuid, org_id uuid, civil_id text);
   alter table app.zz_shadow enable row level security;
   alter table app.zz_shadow force row level security;
   create policy zz_p on app.zz_shadow for select to authenticated using (true);
   grant select on app.zz_shadow to authenticated;`,
  "drop table if exists app.zz_shadow cascade",
  "table in app, table-wide grant"
)
ok(
  "a TABLE in app with a table-wide grant is caught",
  tableWide.raised !== null && /schema app/.test(tableWide.raised),
  `server said: ${tableWide.raised?.split("\n")[0] ?? "nothing — it passed"}`
)

const viewWide = await appProbe(
  `create view app.zz_v as select * from public.owners;
   grant select on app.zz_v to authenticated;`,
  "drop view if exists app.zz_v cascade",
  "view in app, table-wide grant"
)
ok(
  "a VIEW in app (security_invoker = false) with a table-wide grant is caught",
  viewWide.raised !== null && /zz_v/.test(viewWide.raised),
  `server said: ${viewWide.raised?.split("\n")[0] ?? "nothing — it passed"}`
)

const colLevel = await appProbe(
  `create table app.zz_shadow2 (id uuid, org_id uuid, civil_id text);
   alter table app.zz_shadow2 enable row level security;
   alter table app.zz_shadow2 force row level security;
   create policy zz_p2 on app.zz_shadow2 for select to authenticated using (true);
   grant select (id, org_id, civil_id) on app.zz_shadow2 to authenticated;`,
  "drop table if exists app.zz_shadow2 cascade",
  "table in app, COLUMN-level grant"
)
ok(
  "KNOWN RESIDUAL, re-confirmed live: a COLUMN-level grant on a TABLE in app still passes",
  colLevel.raised === null,
  `assert_security_invariants() raised: ${colLevel.raised === null ? "null — the gap is real and open" : colLevel.raised.split("\n")[0]}`
)

// The dangerous shape: a view has no RLS to force, and security_invoker is
// false by default, so this is a complete silent bypass of every policy.
const colView = await appProbe(
  `create view app.zz_v2 as select id, org_id, civil_id from public.owners;
   grant select (id, org_id, civil_id) on app.zz_v2 to authenticated;`,
  "drop view if exists app.zz_v2 cascade",
  "view in app, COLUMN-level grant"
)
ok(
  "KNOWN RESIDUAL, the dangerous half: a COLUMN-level grant on a VIEW in app also passes",
  colView.raised === null,
  `assert_security_invariants() raised: ${colView.raised === null ? "null — a policy-bypassing view migrates cleanly" : colView.raised.split("\n")[0]}`
)

// …and it is genuinely readable, not merely uncaught.
const colViewReadable = await (async () => {
  try {
    await db.exec(`
      create view app.zz_v3 as select id, org_id, civil_id from public.owners;
      grant usage on schema app to authenticated;
      grant select (id, org_id, civil_id) on app.zz_v3 to authenticated;
    `)
    const rows = await as<{ civil_id: string }>(
      { userId: cross.newcomer.authId, email: cross.newcomer.email },
      "select id, org_id, civil_id from app.zz_v3"
    )
    return rows.length
  } catch (e) {
    return `denied: ${(e as Error).message.split("\n")[0]}`
  } finally {
    await db.exec("drop view if exists app.zz_v3 cascade")
  }
})()
ok(
  "…and a role-less colleague really reads owner civil_id through it",
  typeof colViewReadable === "number" && colViewReadable > 0,
  `rows returned to the newcomer: ${colViewReadable}`
)

// ══════════════════════════════════════════════════════════════════════════
section("R6-6 — every WITH CHECK is at least as strong as its own USING")

const staffUpdates = await svc<{ policyname: string; qual: string; withcheck: string }>(
  `select polname as policyname,
          pg_get_expr(polqual, polrelid) as qual,
          pg_get_expr(polwithcheck, polrelid) as withcheck
     from pg_policy where polname like '%\\_staff\\_update'
    order by polname`
)
ok(
  "exactly ten *_staff_update policies exist, matching the finding",
  staffUpdates.length === 10,
  `${staffUpdates.length}: ${staffUpdates.map((p) => p.policyname).join(", ")}`
)
const missing = staffUpdates.filter(
  (p) => !/can_write_product\('property'::product, 'staff'::product_role\)/.test(p.withcheck ?? "")
)
ok(
  "…and every one carries the ladder in its WITH CHECK, read back from pg_policy",
  missing.length === 0,
  missing.length === 0
    ? "all 10 carry can_write_product('property','staff') in polwithcheck"
    : `still weak: ${missing.map((p) => p.policyname).join(", ")}`
)

// Derived, over EVERY update policy rather than the ten named ones.
const allUpdates = await svc<{ rel: string; policyname: string; qual: string; withcheck: string }>(
  `select c.relname as rel, p.polname as policyname,
          pg_get_expr(p.polqual, p.polrelid) as qual,
          pg_get_expr(p.polwithcheck, p.polrelid) as withcheck
     from pg_policy p join pg_class c on c.oid = p.polrelid
    where p.polcmd = 'w' and p.polwithcheck is not null`
)
const helpersOf = (expr: string) =>
  new Set((expr ?? "").match(/app\.[a-z_]+\([^)]*\)/g) ?? [])
const weaker = allUpdates.filter((p) => {
  const q = helpersOf(p.qual)
  const w = helpersOf(p.withcheck)
  return [...q].some((h) => !w.has(h))
})
ok(
  "derived: no UPDATE policy anywhere names an app.* gate in USING it drops from WITH CHECK",
  weaker.length === 0,
  weaker.length === 0
    ? `checked ${allUpdates.length} update policies`
    : `weaker: ${weaker.map((p) => `${p.rel}.${p.policyname}`).join(", ")}`
)

// ══════════════════════════════════════════════════════════════════════════
section("R6-7 — the org owner's recovery grant runs in daylight")

const trig = await svc<{ tgname: string }>(
  `select tgname from pg_trigger t join pg_class c on c.oid = t.tgrelid
    where c.relname = 'user_product_roles' and not t.tgisinternal`
)
ok(
  "user_product_roles carries an audit trigger",
  trig.some((r) => r.tgname === "user_product_roles_audit"),
  `triggers: ${trig.map((r) => r.tgname).join(", ")}`
)

// R5-1b's recovery route, modelled exactly: an ORG OWNER whose owner rank comes
// from a product OTHER than property, holding zero property authority, granting
// themselves ('property','manager') in the open. app.max_org_role() derives org
// rank FROM user_product_roles, so the actor is built rather than stripped —
// deleting the owner's property row would delete the very thing that makes them
// an owner, and the denial that follows would be the probe's fault, not a finding.
const recoverer = cross.newcomer
await svc(
  `insert into public.user_product_roles (org_id, user_id, product, role)
   values ($1, $2, 'daycare', 'owner')`,
  [A.id, recoverer.authId]
)
const recovererActor = { userId: recoverer.authId, email: recoverer.email }
const rank = await as<{ org: boolean; prop: boolean }>(
  recovererActor,
  "select app.has_org_role('owner') as org, app.has_product_role('property','manager') as prop"
)
ok(
  "the recoverer is an org OWNER holding no property authority at all",
  rank[0].org === true && rank[0].prop === false,
  `has_org_role('owner')=${rank[0].org}, has_product_role('property','manager')=${rank[0].prop}`
)

const ownerUserId = recoverer.authId
const before = await svc<{ n: number }>(
  "select count(*)::int as n from public.audit_log where entity_type = 'user_product_roles'"
)
const grantSelf = await attempt(
  recovererActor,
  `insert into public.user_product_roles (org_id, user_id, product, role)
   values ($1, $2, 'property', 'manager')`,
  [A.id, ownerUserId]
)
const after = await svc<{ n: number }>(
  "select count(*)::int as n from public.audit_log where entity_type = 'user_product_roles'"
)
ok(
  "the org owner granting themselves ('property','manager') is witnessed",
  grantSelf.raised === null && Number(after[0].n) === Number(before[0].n) + 1,
  `raised=${grantSelf.raised === null ? "null" : grantSelf.raised.split("\n")[0]}, audit rows ${before[0].n} -> ${after[0].n}`
)

const revokeSelf = await attempt(
  recovererActor,
  "delete from public.user_product_roles where org_id = $1 and user_id = $2 and product = 'property'",
  [A.id, ownerUserId]
)
const afterDel = await svc<{ n: number; act: string }>(
  `select count(*)::int as n, max(action) as act from public.audit_log
    where entity_type = 'user_product_roles'`
)
ok(
  "…and so is its revocation",
  revokeSelf.raised === null && Number(afterDel[0].n) === Number(after[0].n) + 1,
  `raised=${revokeSelf.raised === null ? "null" : revokeSelf.raised.split("\n")[0]}, audit rows ${after[0].n} -> ${afterDel[0].n}`
)

// ══════════════════════════════════════════════════════════════════════════
section("MUTATION — does the derived invariant actually fail when the defect returns?")

/** The invariant, recomputed here independently of the test file. */
const auditedTables = async () =>
  (
    await svc<{ relname: string }>(
      `select c.relname from pg_trigger t
         join pg_class c on c.oid = t.tgrelid
         join pg_namespace n on n.oid = c.relnamespace
        where not t.tgisinternal and n.nspname = 'public'
          and t.tgfoid = 'app.record_audit_row'::regproc
        group by c.relname order by c.relname`
    )
  ).map((r) => r.relname)

const CAST = [
  { label: "org owner", actor: owner },
  { label: "property manager", actor: mgr },
  { label: "property staff", actor: staff },
  { label: "a manager of an unrelated product (daycare)", actor: daycare },
  { label: "gym ghost owner", actor: ghost },
  { label: "newcomer", actor: { userId: cross.newcomer.authId, email: cross.newcomer.email } },
  { label: "landlord", actor: { userId: A.landlord.authId, email: A.landlord.email } },
  { label: "tenant", actor: { userId: A.tenant.authId, email: A.tenant.email } },
  { label: "another office's manager", actor: { userId: world.b.manager.authId, email: world.b.manager.email } },
  { label: "anon", actor: { role: "anon" } },
]

const readSet = async (actor: Record<string, unknown>, sql: string) => {
  try {
    const rows = await as<{ id: string }>(actor, sql)
    return new Set(rows.map((r) => r.id))
  } catch {
    return new Set<string>()
  }
}

const violations = async (): Promise<string[]> => {
  const tables = await auditedTables()
  const found: string[] = []
  for (const table of tables) {
    const live = new Set(
      (await svc<{ id: string }>(`select id from public.${table}`)).map((r) => r.id)
    )
    for (const reader of CAST) {
      const witnessed = await readSet(
        reader.actor,
        `select entity_id as id from public.audit_log where entity_type = '${table}'`
      )
      if (witnessed.size === 0) continue
      const base = await readSet(reader.actor, `select id from public.${table}`)
      const leaked = [...witnessed].filter((id) => live.has(id) && !base.has(id))
      if (leaked.length > 0) found.push(`${table} → ${reader.label}`)
    }
  }
  return [...new Set(found)].sort()
}

const clean = await violations()
ok(
  "baseline: the derived invariant reports no office-side violation",
  clean.length === 0,
  `violations: ${JSON.stringify(clean)}`
)

const originalFn = (
  await svc<{ def: string }>(
    `select pg_get_functiondef(p.oid) as def from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'app' and p.proname = 'can_read_audit_entity'`
  )
)[0].def

// ── mutation 1: reintroduce R6-1 exactly (invitations → has_org_role('manager'))
try {
  await db.exec(`
    create or replace function app.can_read_audit_entity(p_entity_type text, p_row jsonb)
    returns boolean language sql stable set search_path = public, pg_temp as $fn$
      select case
        when p_entity_type in (
          'owners','tenants','buildings','building_owners','units','contracts',
          'cheques','rent_charges','payments','expenses','utility_bills',
          'maintenance_requests','documents'
        ) then app.has_product_role('property','manager')
        when p_entity_type in (
          'payment_gateway_connections','subscription_invoices',
          'subscription_invoice_lines','unit_count_snapshots'
        ) then app.has_org_role('owner')
        when p_entity_type in (
          'organization','organizations','org_settings','org_products','users',
          'invitations','notifications','payment_webhook_events','user_product_roles'
        ) then app.has_org_role('manager')
        else false
      end
    $fn$;
  `)
  const broken = await violations()
  ok(
    "MUTATION 1 (R6-1 restored): the invariant FAILS and names the entity type",
    broken.some((v) => v.startsWith("invitations →")),
    `reported: ${JSON.stringify(broken)}`
  )
  ok(
    "…and it names the ACTOR, not just the table",
    broken.some((v) => /invitations → a manager of an unrelated product \(daycare\)/.test(v)),
    `the daycare entry: ${broken.filter((v) => v.startsWith("invitations")).join(" | ")}`
  )
} finally {
  await db.exec(originalFn)
}

const afterM1 = await violations()
ok(
  "…and the invariant is clean again once the fix is restored",
  afterM1.length === 0,
  `violations: ${JSON.stringify(afterM1)}`
)

// ── mutation 2: one of R6-3's sites — notifications, checked on the day it
//    gets a trigger, which is the latent half of the finding.
const notifId = crypto.randomUUID()
try {
  await svc(
    `insert into public.notifications (id, org_id, user_id, type, title_en, title_ar)
     values ($1, $2, $3, 'test', 'T', 'ت')`,
    [notifId, A.id, A.staff.authId]
  )
  await db.exec(`
    create trigger notifications_audit after insert or update or delete
      on public.notifications for each row execute function app.record_audit_row();
  `)
  // The pre-fix branch: notifications fell through to the org-manager rung.
  await db.exec(`
    create or replace function app.can_read_audit_entity(p_entity_type text, p_row jsonb)
    returns boolean language sql stable set search_path = public, pg_temp as $fn$
      select case
        when p_entity_type = 'notifications' then app.has_org_role('manager')
        else false
      end
    $fn$;
  `)
  // Re-fire the trigger so an audit row exists for the live notification.
  await svc("update public.notifications set type = 'test2' where id = $1", [notifId])

  const broken2 = await violations()
  ok(
    "MUTATION 2 (R6-3's notifications site): the invariant catches a table it never names",
    broken2.some((v) => v.startsWith("notifications →")),
    `reported: ${JSON.stringify(broken2)}`
  )
} finally {
  await db.exec("drop trigger if exists notifications_audit on public.notifications")
  await db.exec(originalFn)
  await svc("delete from public.audit_log where entity_type = 'notifications'")
  await svc("delete from public.notifications where id = $1", [notifId])
}

const afterM2 = await violations()
ok(
  "…and clean again afterwards",
  afterM2.length === 0,
  `violations: ${JSON.stringify(afterM2)}`
)

console.log(`\n════════════════════════════════════════`)
console.log(`  ${pass} passed, ${fail} failed`)
if (fail > 0) console.log(`  failures:\n${failures.map((f) => `    - ${f}`).join("\n")}`)
console.log(`════════════════════════════════════════`)
process.exit(fail > 0 ? 1 : 0)
