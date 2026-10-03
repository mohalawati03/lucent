import { readdir, readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, createTestDb } from "../migrations"

import type { PGlite } from "@electric-sql/pglite"

/** This directory, so an allow-list entry that names a probe file can be read. */
const SUITE_DIR = dirname(fileURLToPath(import.meta.url))

/**
 * ══════════════════════════════════════════════════════════════════════════
 *  Invariants whose SELECTION PREDICATE is the whole catalogue.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * invariants.test.ts, written after round 4, was good work and it missed R5-2
 * completely. Not because any of its six rules was wrong — every one of them
 * still holds — but because all six SELECT A NARROW SET AND CHECK IT, and each
 * narrowing is a scope:
 *
 *   "…where n.nspname = 'app'"                        — schema app
 *   "…where a.name ~ 'org' and the type is uuid"      — a parameter named org
 *   "…from pg_policy p join pg_class c"               — a table that has policies
 *
 * R5-2 walked out through all three at once. app.record_audit_row() lives in
 * app but takes NO arguments, so the org-id predicate never saw it; no policy
 * names it, so the policy predicate never saw it; and the rule it broke was
 * about EXECUTE rather than about a grant on a table. It kept PUBLIC execute
 * from the blanket `grant execute on all functions in schema app`, and a tenant
 * portal token attached it to a temp table and forged audit rows in another
 * organisation.
 *
 * The auditor's sentence, which is the brief for this file: "data-driven
 * invariants inherit the blind spots of their selection predicate, and that
 * predicate deserves the same adversarial reading the policies get."
 *
 * So every rule below starts from EVERYTHING — every function in every schema,
 * every relation a client role can read, every column of every one of them,
 * every table carrying an org_id — and then SUBTRACTS what is explicitly
 * allow-listed. The default answer for anything new is "this is a violation".
 *
 * ── what an allow-list entry has to be ─────────────────────────────────────
 *
 * A named entry, a reason in prose, and wherever the reason states a checkable
 * fact, a test that checks it. An allow-list nobody checks is a hole with a
 * comment on it — and both stale entries and new violations fail here, because
 * an entry for something that no longer exists is a rule that has quietly
 * stopped applying to anything.
 *
 * ── and every failure names the object ─────────────────────────────────────
 *
 * A developer adding a table or a function in build step 2 will not read this
 * file first. They will read the failure. Every assertion below compares a list
 * of fully-qualified names against [], so the failure says which object,
 * which column, and which rule.
 */

let db: PGlite

/**
 * Two organisations and one member each, seeded here rather than taken from
 * world.ts.
 *
 * Everything in this file reads the catalogue, except one rule: B's execution
 * probe, which has to CALL each helper as somebody and hand it somebody else's
 * ids. That needs rows. Two organisations with one member and one landlord each
 * is the whole requirement — nothing here asserts anything about the data — and
 * building it inline keeps this file's other twenty-nine assertions independent
 * of a fixture that eight other suites are free to change.
 */
const seedTwoOrganisations = async () => {
  const orgs = [
    {
      id: crypto.randomUUID(),
      slug: "cat-home",
      user: crypto.randomUUID(),
      owner: crypto.randomUUID(),
      // On the payroll, holding no product role: the actor the two manager-gated
      // views have to refuse, so their exception is checked by execution rather
      // than by reading the gate out of the view definition.
      stranger: crypto.randomUUID(),
    },
    {
      id: crypto.randomUUID(),
      slug: "cat-away",
      user: crypto.randomUUID(),
      owner: crypto.randomUUID(),
      stranger: crypto.randomUUID(),
    },
  ]

  for (const org of orgs) {
    await db.query("insert into auth.users (id, email) values ($1, $2)", [
      org.user,
      `member@${org.slug}.test`,
    ])
    await db.query("insert into auth.users (id, email) values ($1, $2)", [
      org.stranger,
      `stranger@${org.slug}.test`,
    ])
  }

  await asRole(db, { role: "service_role" }, async (tx) => {
    for (const org of orgs) {
      await tx.query(
        `insert into public.organizations
           (id, name_en, name_ar, slug, cr_number, phone, email, governorate,
            subscription_status, billed_units, unit_rate_baisa)
         values ($1, $2, 'منظمة', $3, $4, '+968 2400 0000', $5, 'Muscat', 'active', 10, 950)`,
        [org.id, org.slug, org.slug, `CR-${org.slug}`, `office@${org.slug}.test`]
      )
      await tx.query(
        `insert into public.org_products
           (org_id, product, status, billed_quantity, unit_rate_baisa, activated_at)
         values ($1, 'property', 'active', 10, 950, now())`,
        [org.id]
      )
      await tx.query(
        "insert into public.users (id, org_id, name, email) values ($1, $2, 'Member', $3)",
        [org.user, org.id, `member@${org.slug}.test`]
      )
      await tx.query(
        "insert into public.user_product_roles (org_id, user_id, product, role) values ($1, $2, 'property', 'manager')",
        [org.id, org.user]
      )
      await tx.query(
        "insert into public.users (id, org_id, name, email) values ($1, $2, 'Stranger', $3)",
        [org.stranger, org.id, `stranger@${org.slug}.test`]
      )
      await tx.query(
        `insert into public.owners (id, org_id, name_en, name_ar, phone, civil_id)
         values ($1, $2, 'Landlord', 'مالك', '+968 9900 0001', $3)`,
        [org.owner, org.id, `CI-${org.slug}`]
      )
      // One tenant carrying §15 data, so the manager gate on tenants_sensitive
      // is checked against a row rather than against an empty view.
      await tx.query(
        `insert into public.tenants (org_id, name_en, name_ar, phone, civil_id, passport_number)
         values ($1, 'Tenant', 'مستأجر', '+968 9900 0002', $2, $3)`,
        [org.id, `CI-T-${org.slug}`, `P-${org.slug}`]
      )
    }
  })

  return orgs
}

let orgs: Awaited<ReturnType<typeof seedTwoOrganisations>>

beforeAll(async () => {
  db = await createTestDb()
  orgs = await seedTwoOrganisations()
}, 120_000)

afterAll(async () => {
  await db.close()
})

/**
 * Catalogue reads run as the connection's own role rather than through
 * asRole(). information_schema views filter themselves to rows where the
 * current user is grantor or grantee, so column_privileges read under
 * service_role returns ZERO rows for grants made BY the owner TO authenticated
 * — and a test built on that empty result passes for the same reason an
 * unplugged smoke alarm never goes off. Nothing here reads customer data.
 *
 * Everything that needs a ROLE's view of a privilege goes through
 * has_*_privilege() instead, which answers about the named role rather than
 * about the caller.
 */
const query = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  db.query<R>(sql, params).then((r) => r.rows)

const CLIENT_ROLES = ["anon", "authenticated"] as const

/** The marketing lead form (0001) predates every organisation. */
const ANON_FUNNEL = "leads"

/**
 * Schemas that are not ours to police. On a hosted Supabase project auth,
 * storage, extensions, graphql, realtime, vault and pgbouncer arrive with
 * definer functions of their own and failing a migration over them would fail
 * every deploy. They are subtracted BY NAME, and the subtraction is checked:
 * the test below requires that anything left in them is a built-in (C or
 * internal language), so a SQL or plpgsql function of OURS parked in one of
 * them is still caught.
 *
 * `auth` is in this list and it is the one that matters in this harness, since
 * src/migrations.ts recreates auth.uid()/jwt()/role()/email() to stand in for
 * Supabase's. Those four are not SECURITY DEFINER and would pass anyway; they
 * are covered by the language check like everything else.
 */
const FOREIGN_SCHEMAS = [
  "pg_catalog",
  "information_schema",
  "pg_toast",
  "auth",
  "storage",
  "extensions",
  "graphql",
  "graphql_public",
  "realtime",
  "vault",
  "pgbouncer",
  "cron",
  "net",
  "supabase_functions",
  "supabase_migrations",
] as const

const OUR_SCHEMAS = ["public", "app"] as const

// ═══════════════════════════════════════════════════════════════════════════
// A. Every SECURITY DEFINER function, in every schema, with PUBLIC revoked
// ═══════════════════════════════════════════════════════════════════════════

describe("a security definer function anywhere in the cluster", () => {
  /**
   * A SECURITY DEFINER function runs as its OWNER. The owner of this schema
   * bypasses row security — assert_security_invariants() in 0006 fails the
   * migration if it ever stops doing so, because every app.* helper and every
   * view depends on it. So EXECUTE on a definer function is a standing offer of
   * the owner's privileges to whoever holds it, and PUBLIC means every role in
   * the cluster including anon.
   *
   * Two things make this rule easy to break without noticing, and both produced
   * R5-2:
   *
   *   1. `create function` grants EXECUTE to PUBLIC BY DEFAULT. A function
   *      nobody has touched is OPEN, not closed. Its proacl is NULL, and NULL
   *      does not mean "no grants" — it means the built-in default, which for a
   *      function includes PUBLIC. acldefault() is what turns the NULL into the
   *      ACL it stands for; reading proacl directly is how a default-open
   *      function reads as closed, and it is why this query cannot be written
   *      the obvious way.
   *
   *   2. `grant execute on all functions in schema app to authenticated` is
   *      written for the authorisation helpers, which every policy calls and
   *      which therefore MUST stay executable by the querying role. It sweeps up
   *      whatever else happens to live in the schema.
   *
   * The old test exempted trigger functions on the reasoning that they cannot be
   * called. They can be ATTACHED: CREATE TRIGGER checks EXECUTE, and any role
   * may create a temp table. There is no return type that makes a definer
   * function safe, so there is no exemption by return type here.
   */

  /**
   * Definer functions that must remain callable by PUBLIC. Empty, and it should
   * stay empty: a definer function that everyone may call is an escalation with
   * a use case attached, and the use case has to be written next to the name.
   *
   * Anything added here needs a sentence saying WHOSE privileges it lends out
   * and why that is safe for an unauthenticated caller.
   */
  const PUBLIC_MAY_EXECUTE: Record<string, string> = {}

  /**
   * Definer functions granted to anon BY NAME — a stronger claim than a PUBLIC
   * grant, because somebody wrote the role out, and the sentence beside the
   * name is the argument they owed. The bar is 0041's header: the function must
   * answer a question an unauthenticated browser could establish anyway, and
   * return no row data, no counts, nothing an org owns.
   */
  const ANON_MAY_EXECUTE: Record<string, string> = {
    "subdomain_is_available(text)":
      "0041 §2 and its header: the checkout form's live slug check, the schema's FIRST and only deliberate anon-executable definer. It reads only the EXISTENCE of a slug and answers {available boolean, reason} — the same fact a browser learns by visiting https://{slug}.lucentsuite.com — with no row data, no counts, nothing an org owns; the 0041 revoke strips PUBLIC first so the grant is to anon by name, which is the distinction assert_security_invariants() draws.",
  }

  type Fn = { schema: string; sig: string; grantee: string; lang: string; secdef: boolean }

  const definerGrants = (grantees: readonly string[]) =>
    query<Fn>(
      `select n.nspname as schema,
              p.oid::regprocedure::text as sig,
              coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') as grantee,
              l.lanname as lang,
              p.prosecdef as secdef
         from pg_catalog.pg_proc p
         join pg_catalog.pg_namespace n on n.oid = p.pronamespace
         join pg_catalog.pg_language l on l.oid = p.prolang
         cross join lateral aclexplode(
           coalesce(p.proacl, acldefault('f', p.proowner))
         ) as a
        where p.prosecdef
          and a.privilege_type = 'EXECUTE'
          and coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') = any ($1::text[])
        order by 1, 2`,
      [grantees]
    )

  it("is being measured against a real population, not an empty catalogue", async () => {
    // The guard on every negative assertion in this file. "No violations" over
    // nothing is not a result.
    const [{ definers, schemas }] = await query<{ definers: number; schemas: number }>(
      `select count(*)::int as definers,
              count(distinct p.pronamespace)::int as schemas
         from pg_proc p where p.prosecdef`
    )
    expect(Number(definers)).toBeGreaterThan(25)
    expect(Number(schemas)).toBeGreaterThan(0)
  })

  it("hands PUBLIC no execute right, in ANY schema — allow-list and all", async () => {
    const rows = await definerGrants(["PUBLIC"])
    const offenders = rows.filter((r) => PUBLIC_MAY_EXECUTE[r.sig] === undefined)
    expect(
      offenders.map((r) => `${r.sig} [${r.schema}]`),
      "a definer function offers its owner's privileges to every role in the cluster. Add an explicit `revoke all on function … from public` beside it."
    ).toEqual([])
  })

  it("hands anon no execute right on one either, beyond the named 0041 exception", async () => {
    // PUBLIC includes anon, so this is implied — until somebody grants anon
    // directly, which the PUBLIC query above would not see. 0041 §2 did exactly
    // that, once, deliberately, and argued it in its header: the availability
    // boolean is subtracted here BY NAME and everything else is a violation.
    const rows = await definerGrants(["anon"])
    const offenders = rows.filter((r) => ANON_MAY_EXECUTE[r.sig] === undefined)
    expect(
      offenders.map((r) => `${r.sig} [${r.schema}]`),
      "a definer function is executable by an unauthenticated visitor. If that is deliberate, argue it the way 0041's header argues subdomain_is_available and add it to ANON_MAY_EXECUTE."
    ).toEqual([])
  })

  it("subtracts only schemas that are genuinely not ours, and proves it", async () => {
    // The one subtraction rule A makes. A foreign schema is allowed to contain
    // definer functions this file does not police, but only BUILT-IN ones: a
    // plpgsql or sql function is something somebody wrote, and something
    // somebody wrote in `storage` is not Supabase shipping it, it is us hiding
    // it. Anything in a foreign schema written in a non-built-in language is
    // reported here even though rule A skips it.
    const rows = await query<{ schema: string; sig: string; lang: string }>(
      `select n.nspname as schema, p.oid::regprocedure::text as sig, l.lanname as lang
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
         join pg_language l on l.oid = p.prolang
        where n.nspname = any ($1::text[])
          and l.lanname not in ('c', 'internal')
          and p.prosecdef
        order by 1, 2`,
      [[...FOREIGN_SCHEMAS]]
    )
    expect(
      rows.map((r) => `${r.sig} (${r.lang}) in ${r.schema}`),
      "a definer function written in our own language is parked in a schema this file treats as somebody else's"
    ).toEqual([])
  })

  it("carries no stale allow-list entry", async () => {
    // An entry for a function that no longer exists is a rule that has stopped
    // applying to anything, and it will be read as "this was considered". Both
    // lists are held to it, and the anon entries additionally have to still
    // CARRY the anon grant they excuse — an entry surviving a revoke would
    // read as a standing invitation to grant it back.
    for (const [sig, reason] of Object.entries({
      ...PUBLIC_MAY_EXECUTE,
      ...ANON_MAY_EXECUTE,
    })) {
      expect(reason.length, `${sig} is allow-listed with no reason`).toBeGreaterThan(30)
      const rows = await query<{ secdef: boolean }>(
        `select p.prosecdef as secdef from pg_proc p
          where p.oid::regprocedure::text = $1`,
        [sig]
      )
      expect(rows, `${sig} is allow-listed and does not exist`).toHaveLength(1)
      expect(rows[0].secdef, `${sig} is allow-listed and is not security definer`).toBe(true)
    }

    const anonGranted = new Set((await definerGrants(["anon"])).map((r) => r.sig))
    expect(
      Object.keys(ANON_MAY_EXECUTE).filter((sig) => !anonGranted.has(sig)),
      "ANON_MAY_EXECUTE excuses an anon grant that no longer exists: remove the entry so the list keeps meaning what it says"
    ).toEqual([])
  })

  it("pins search_path on every one of them in our own schemas", async () => {
    // A definer function without a pinned search_path is a definer function
    // whose object resolution the CALLER chooses.
    const rows = await query<{ sig: string }>(
      `select p.oid::regprocedure::text as sig
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = any ($1::text[])
          and p.prosecdef
          and not exists (
            select 1 from unnest(coalesce(p.proconfig, array[]::text[])) as cfg
             where cfg like 'search_path=%'
          )
        order by 1`,
      [[...OUR_SCHEMAS]]
    )
    expect(rows.map((r) => r.sig)).toEqual([])
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// B. Every function a client can call that takes an id
// ═══════════════════════════════════════════════════════════════════════════

describe("a function a client token can call that takes an id", () => {
  /**
   * R4-9's rule, widened from "a uuid parameter whose NAME contains org" to
   * "any id at all", because the name of a parameter is a convention and a
   * convention is not a control. app.document_visible_to_owner(p_entity_type,
   * p_entity_id) takes no organisation and decides whether a landlord may read
   * a document; app.can_manage_user(p_user_id) takes no organisation and decides
   * who may rewrite a colleague's email address, which is their password-reset
   * address.
   *
   * The rule: a function that is handed an id must resolve WHO IS ASKING from
   * the session, and must not simply answer about whatever it was handed. It
   * cannot be "not executable by authenticated" — that was tried and it does not
   * work: a policy expression is checked against the QUERYING user's privileges,
   * so every helper a policy names has to stay executable by the role the policy
   * defends against. Revoking closed a tenant's own maintenance-request insert.
   *
   * So the property asserted is the one underneath: the answer depends on the
   * caller. Statically, the body has to consult a caller-derived source. By
   * execution, every function whose arguments are ALL uuid is called with
   * another organisation's ids by two different actors, and must never say yes.
   */
  const CALLER_DERIVED = [
    "auth.uid",
    "current_org_id",
    "caller_holds_org",
    "is_platform_admin",
    "is_billing_caller",
    "has_product_role",
    "has_org_role",
    "max_org_role",
    "owner_ids_for_current_user",
    "tenant_ids_for_current_user",
    "portal_org_ids",
    "has_support_session",
    "can_read_owner_scope",
    // 0047's one gate for the referral programme's admin doors: it raises
    // unless app.is_platform_admin() (and, for an action, session_is_aal2()).
    "require_affiliate_admin",
  ] as const

  /**
   * The functions of this shape whose arguments are not all uuid, so the generic
   * execution probe below cannot construct a call for them. Each one needs a
   * hand-written foreign-scope probe somewhere in this suite or in
   * round-four.test.ts / round-five.test.ts, and this list is what makes adding
   * a new one an ERROR rather than a silent gap: the catalogue query finds it
   * automatically, and it will not be on this list.
   */
  const PROBED_BY_HAND: Record<string, string> = {
    "app.begin_support_session(uuid,text)":
      "R4-9 in round-four.test.ts: a platform admin opening a session on a foreign org, and a non-admin refused",
    "app.document_visible_to_owner(document_entity_type,uuid)":
      "portal-isolation.test.ts: a landlord against another landlord's building and another office's contract",
    "app.document_visible_to_tenant(document_entity_type,uuid)":
      "portal-isolation.test.ts and internal-notes.test.ts: a tenant against another tenant's contract",
    "app.invitation_link_valid(invitation_role,uuid,product)":
      "write-integrity.test.ts: a manager pointing a portal invitation at another office's landlord and tenant",
    "app.parent_in_current_org(text,uuid)":
      "write-integrity.test.ts: a child row attached to a foreign parent and to a soft-deleted one",
    "app.portal_product_is_writable(uuid,product)":
      "R4-9 in round-four.test.ts: called with a foreign org id by a portal user of another office",
    "app.row_entity_in_org(text,uuid,uuid)":
      "R4-9 in round-four.test.ts: called with a foreign org id, and cross-org.test.ts for the policy that uses it",
    "app.tenant_can_read_utility_bill(uuid,date,date)":
      "portal-isolation.test.ts: a tenant against a unit they do not rent and a period before their tenancy",
    "public.create_invitation(invitation_role,text,product,uuid,text,interval)":
      "round-five.test.ts R5-1 step 2, and write-integrity.test.ts: minting pointed at another office's landlord",
    "public.create_share_link(share_link_kind,uuid,uuid,uuid,date,date,text,interval)":
      "share-links.test.ts: a property manager of one office handing create_share_link another office's payment (receipt) and another office's owner (statement), each refused because the function resolves the document against app.current_org_id() and app.owner_ids_for_current_user(), so the foreign document is invisible to them and no link is minted; a staff caller is allowed a receipt but refused a statement, and a portal landlord may mint only their own statement",
    "public.insert_contract_schedule(uuid,jsonb)":
      "contract-schedule-commit.test.ts: a caller of another organisation refused because the contract is invisible to them, and a read-only organisation refused at the child insert",
    "public.dashboard_upcoming(integer,uuid)":
      "dashboard-aggregates.test.ts: a property manager of one office calling dashboard_upcoming with another office's building id, which resolves against app.current_org_id() so the foreign building matches none of the caller's rows and the list comes back empty, and a staff session refused by the restated manager gate",
    "public.record_payment(uuid,bigint,text,uuid,text,uuid,timestamp with time zone,text)":
      "record-payment.test.ts: a property staff member of one office handing record_payment another office's contract, refused because the contract resolves against app.current_org_id() and the foreign contract is invisible to them, leaving org B's charge and ledger untouched; also a foreign charge and cheque named on the caller's own contract, and a read-only organisation refused by the restated write lock",
    "public.reject_payment_submission(uuid,text)":
      "payment-submissions.test.ts: a property staff member of one office rejecting another office's pending transfer submission, refused with a check_violation because reject_payment_submission resolves the submission against app.current_org_id() and the foreign submission is invisible to them, leaving org B's submission pending; a read-only organisation is refused by the restated write lock",
    "public.generate_sale_installments(uuid,jsonb)":
      "unit-sales.test.ts: a property staff member of one office handing generate_sale_installments another office's sale listing and a jsonb plan, refused with a check_violation because it resolves the listing against app.current_org_id() and the foreign listing is invisible to them, so no instalment rows are written into org B; a read-only organisation is refused by the restated write lock",
    "public.record_sale_installment_payment(uuid,bigint)":
      "unit-sales.test.ts: a property staff member of one office handing record_sale_installment_payment another office's instalment id, refused with a check_violation because it resolves the instalment against app.current_org_id() and the foreign row is invisible to them, leaving org B's instalment untouched; overpayment beyond the instalment total is refused and a read-only organisation is refused by the restated write lock",
    "public.complete_unit_sale(uuid,bigint,uuid)":
      "unit-sales.test.ts: a property manager of one office handing complete_unit_sale another office's listing, refused with a check_violation because it resolves the listing against app.current_org_id() and the foreign listing is invisible to them, so org B's listing stays for_sale and its unit's sold_* markers stay null; a staff session is refused by the restated manager write lock and a read-only organisation by the write lock",
    "public.attach_maintenance_photos(uuid,text[])":
      "tenant-maintenance-photos.test.ts: a tenant of another office handing attach_maintenance_photos a foreign maintenance request and photo keys, refused because it resolves the request against the caller's own tenant identities and the foreign request is invisible to them, so no photo urls are attached",
    "public.replace_cheque(uuid,text,date,bigint,text,text,text)":
      "cheque-management.test.ts: a property manager of one office attempting to replace a cheque held by another office, refused with a check_violation because replace_cheque resolves the original against app.current_org_id() and the foreign cheque is invisible to them, leaving org B's cheque and ledger untouched",
    "public.start_impersonation(text,uuid,uuid)":
      "platform-admin.test.ts: a non-admin (an org owner and a session with no org) handed start_impersonation another org's id, refused with insufficient_privilege because it asserts app.is_platform_admin() before writing a row, so no impersonation session and no audit row are created; a real platform admin succeeds and the row it writes is bounded and audited",
    "public.admin_suspend_organization(uuid,text)":
      "platform-admin.test.ts: a non-admin handed admin_suspend_organization another org's id, refused with insufficient_privilege because it asserts app.is_platform_admin() first; the org's subscription_status is unchanged and no audit row is written, and an admin's call flips it to read_only",
    "public.admin_reactivate_organization(uuid,text)":
      "platform-admin.test.ts: a non-admin handed admin_reactivate_organization another org's id, refused with insufficient_privilege because it asserts app.is_platform_admin() first, leaving the org's subscription_status untouched; an admin's call restores it to active",
    "public.admin_set_product_status(uuid,product,subscription_status,text)":
      "platform-admin.test.ts: a non-admin handed admin_set_product_status another org's product, refused with insufficient_privilege because it asserts app.is_platform_admin() first, leaving org_products.status untouched; an admin toggles a product on and off",
    "public.generate_subscription_invoice(uuid,date)":
      "billing.test.ts (billing authorisation and isolation): an org owner handed generate_subscription_invoice another org's id, refused because it asserts app.is_billing_caller() (service role or platform admin) first, so no invoice or line is written; a service-role/admin caller builds one invoice with one line per active product at exact baisa",
    "public.archive_unit(uuid,text)":
      "price-list.test.ts (0064): org B's manager handed archive_unit one of org A's units with a reason is refused because the unit is resolved inside app.current_org_id() before anything is written, so org A's unit stays active; a missing reason is refused, staff are refused by the manager ladder, and every guard names its reason",
    "public.admin_grant_ramp_up(uuid,integer,text,date)":
      "ramp-and-archive.test.ts (0066): an org owner handed admin_grant_ramp_up their own and another org's id is refused with insufficient_privilege because it asserts app.is_platform_admin() before reading anything, leaving the subscription untouched; an admin without a reason, or for 7 months, is refused, and a second grant to the same office is refused",
    "public.admin_review_account_flag(uuid,text,numeric)":
      "ramp-and-archive.test.ts (0066): an org owner handed admin_review_account_flag another org's id is refused with insufficient_privilege because it asserts app.is_platform_admin() first, so no review is written; an admin's review quiets the flag until its number doubles",
    "public.admin_set_custom_rate(uuid,bigint,text,date)":
      "price-list.test.ts (0064): an org owner handed admin_set_custom_rate their own and another org's id is refused with insufficient_privilege because it asserts app.is_platform_admin() before reading anything, leaving the negotiated rate untouched; an admin without a reason is refused, and an admin with one sets the rate the next invoice bills",
    "public.mark_subscription_past_due(uuid,text)":
      "billing.test.ts (billing authorisation and isolation): an org owner handed mark_subscription_past_due another org's id, refused because it asserts app.is_billing_caller() first, leaving subscription_status untouched; a billing caller opens the 14-day grace window",
    "public.cancel_subscription(uuid,text,timestamp with time zone)":
      "billing.test.ts (billing authorisation and isolation): an org owner handed cancel_subscription another org's id, refused because it asserts app.is_billing_caller() first, leaving subscription_status untouched; a billing caller records the cancellation with a retention marker and a first-30-days refund flag",
    "public.mark_subscription_invoice_paid(uuid,text)":
      "founder-command-center.test.ts (0041's lifecycle doors): an org owner handed mark_subscription_invoice_paid ANOTHER org's open invoice id, refused with insufficient_privilege because it asserts app.is_billing_caller() (service role or platform admin) before touching anything, so the foreign invoice stays 'sent' and no period rolls; a session with no org is refused the same way, and a billing caller settles the invoice",
    "public.set_unit_availability(uuid,text,text)":
      "sales-module.test.ts (0059): org B's manager handed set_unit_availability one of org A's units is refused because the unit is resolved inside app.current_org_id() before anything moves, and the unit's availability and log are unchanged; an unknown status is refused; a staff member of the office moves it and the move is logged",
    "public.set_commission_status(uuid,text)":
      "sales-module.test.ts (0059): org B's manager handed set_commission_status one of org A's commission ids is refused because the row is matched inside app.current_org_id(), leaving it pending; staff are refused by the manager ladder; an unknown status is refused; a manager marks it collected",
    "public.complete_unit_sale(uuid,bigint,uuid,uuid,boolean)":
      "price-list.test.ts (0064): org B's manager handed complete_unit_sale one of org A's listings with the keep-managing answer is refused because the listing is resolved inside app.current_org_id(), so the listing stays open and no answer is written; a manager of the office completes a sale and the answer lands on the listing",
    "public.complete_unit_sale(uuid,bigint,uuid,uuid)":
      "sales-module.test.ts (0059): org B's manager handed complete_unit_sale one of org A's listings is refused because the listing is resolved inside app.current_org_id(), and a closing agent from another office is refused by app.is_colleague(); a manager completes a sale and the commission splits exactly between the listing and closing agents",
    "public.developer_set_availability(uuid,text,text)":
      "developer-portal.test.ts (0062): a developer login handed a unit of a building the office never shared — and a unit of another office — is refused because the unit's building is checked against app.developer_building_ids() before anything moves; an office manager who is no developer is refused the same way; an unknown status is refused; a shared unit's move is logged as the developer's and withdraws the office's listing",
    "public.set_unit_owner(uuid,uuid,date)":
      "unit-ownership.test.ts (0057): org B's manager handed set_unit_owner one of org A's units is refused because the unit is resolved inside app.current_org_id() before anything is written, and org A's holdings are unchanged; staff are refused by the manager ladder, a future date is refused, a manager records a new holder and can hand the unit back to its building's owners",
    "public.admin_prospect_save(uuid,jsonb)":
      "prospects.test.ts (0052): an office owner and an aal1 admin each refused admin_prospect_save by app.require_affiliate_admin (platform admin AND aal2) before anything is read or written; an aal2 admin creates a call-in by hand, moves it along its stages, and is refused an unknown stage and an id that does not exist",
    "public.admin_affiliate_set_status(uuid,text,text)":
      "affiliate-program.test.ts: a partner and an office owner each handed admin_affiliate_set_status a partner's id, refused with insufficient_privilege by app.require_affiliate_admin (platform admin AND aal2) before anything is read, so the partner's status and the trail are untouched; an aal2 admin suspends with a reason that lands in the trail",
    "public.admin_referral_void(uuid,text)":
      "affiliate-program.test.ts: a partner and an office owner each handed admin_referral_void a referral id, refused by app.require_affiliate_admin before the row is locked; an aal2 admin voids it and its unpaid commission with the reason in the trail",
    "public.admin_commission_approve(uuid,text)":
      "affiliate-program.test.ts: a partner and an office owner each handed admin_commission_approve a commission id, refused by app.require_affiliate_admin, leaving it pending; an aal2 admin moves a pending commission to eligible early with a reason",
    "public.admin_commission_void(uuid,text)":
      "affiliate-program.test.ts: a partner, an office owner and an aal1 admin each handed admin_commission_void a commission id, refused — the aal1 roster member by the aal2 half of app.require_affiliate_admin — and an empty reason refused by app.require_reason",
    "public.admin_commission_set_net(uuid,bigint,text)":
      "affiliate-program.test.ts: a partner and an office owner refused admin_commission_set_net by app.require_affiliate_admin; an aal2 admin's correction recomputes the amount at the commission's own rate and cap and records net_overridden",
    "public.admin_affiliate_record_payout(uuid,uuid[],text,text,text)":
      "affiliate-program.test.ts: a partner and an office owner refused admin_affiliate_record_payout by app.require_affiliate_admin; an aal2 admin naming one partner with ANOTHER partner's commission ids is refused (every commission must be this partner's and ready), and a real payout marks exactly its commissions paid",
    "public.map_detail(text,uuid)":
      "oman-map.test.ts (0067): an office owner, an office manager, a tenant and a visitor each handed map_detail a real pin's id and a real office's id are refused by app.require_affiliate_admin (platform admin) before anything is read, so no pin, phone or visit reaches them",
    "public.map_update_building(uuid,jsonb)":
      "oman-map.test.ts (0067): an office owner, an office manager, a tenant and a visitor each handed map_update_building a real pin's id with a new name and status are refused by app.require_affiliate_admin (platform admin AND aal2) and the row is compared whole afterwards, unchanged; an aal1 admin is refused for the missing second factor",
    "public.map_update_office(uuid,jsonb)":
      "oman-map.test.ts (0067): an office owner, an office manager, a tenant and a visitor each handed map_update_office a real office pin's id are refused by app.require_affiliate_admin (platform admin AND aal2) before anything is written",
    "public.map_attach_media(text,uuid,jsonb)":
      "oman-map.test.ts (0067): an office owner, an office manager, a tenant and a visitor each handed map_attach_media a real pin's id and a photo path are refused by app.require_affiliate_admin before the pin is touched, and the row is unchanged",
    "public.map_delete(text,uuid)":
      "oman-map.test.ts (0067): an office owner, an office manager, a tenant and a visitor each handed map_delete a real pin's and a real office's id are refused by app.require_affiliate_admin, and the pin stays on the map",
    "public.map_convert_to_prospect(text,uuid)":
      "oman-map.test.ts (0067): an office owner, an office manager, a tenant and a visitor each handed map_convert_to_prospect a real pin's and a real office's id are refused by app.require_affiliate_admin before a prospect is minted; an aal2 admin converts a pin with a number, and a second pin with the same number joins the same prospect",
    "public.provision_subscription(uuid,text,text,text,text,integer,billing_cycle,language_code,text)":
      "founder-command-center.test.ts (0041's lifecycle doors): an org owner and a no-org session each handed provision_subscription a checkout request, refused with insufficient_privilege because it asserts app.is_billing_caller() before reading the request, so no organisation, invoice or owner invitation is minted — the slug they asked for stays unclaimed",
  }

  type Fn = { schema: string; sig: string; args: string; prosrc: string; all_uuid: boolean; arity: number }

  /**
   * The whole catalogue: every function ANY client role may execute that takes
   * at least one uuid, minus the foreign schemas — and the subtraction is
   * verified in rule A above by requiring anything left in them to be built-in.
   * pg_catalog's uuid_eq/uuid_lt/uuid_hash live there and are exactly what would
   * otherwise flood this list.
   */
  const idTakingFunctions = () =>
    query<Fn>(
      // Spelled out rather than taken from ::regprocedure, which drops the
      // schema for anything on the search_path — so public.create_invitation()
      // would render as create_invitation() and no allow-list key could name it
      // unambiguously.
      `select n.nspname as schema,
              n.nspname || '.' || p.proname || '('
                || array_to_string(p.proargtypes::regtype[], ',') || ')' as sig,
              pg_get_function_identity_arguments(p.oid) as args,
              p.prosrc,
              (select bool_and(t = 'uuid'::regtype::oid)
                 from unnest(p.proargtypes::oid[]) t) as all_uuid,
              array_length(p.proargtypes::oid[], 1) as arity
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname <> all ($1::text[])
          and (has_function_privilege('authenticated', p.oid, 'execute')
               or has_function_privilege('anon', p.oid, 'execute'))
          and 'uuid'::regtype::oid = any (p.proargtypes::oid[])
        order by 1, 2`,
      [[...FOREIGN_SCHEMAS]]
    )

  it("is a population worth checking", async () => {
    const found = await idTakingFunctions()
    expect(found.length).toBeGreaterThan(8)
  })

  it("names as caller-derived only sources that really do read the session", async () => {
    /**
     * CALLER_DERIVED is an allow-list too, and it is the one shaped to fail
     * SILENTLY: it is used as a POSITIVE test — "the body mentions one of these,
     * so the function consults the caller" — so a name that no longer resolves
     * to anything does not raise, it merely stops matching, and every function
     * relying on it becomes a violation nobody can explain. Worse, a name that
     * resolves to a function which has QUIETLY STOPPED reading the session turns
     * the whole rule into a rubber stamp.
     *
     * Both halves are read back out of the catalogue: each name exists, and each
     * one reaches auth.uid()/jwt()/email()/role() — the only four things in this
     * database that differ per caller — by following calls, not by assertion.
     */
    const bodies = await query<{ schema: string; proname: string; prosrc: string }>(
      `select n.nspname as schema, p.proname, p.prosrc
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('app', 'public', 'auth')`
    )
    const byName = new Map<string, string[]>()
    for (const row of bodies) {
      if (!byName.has(row.proname)) byName.set(row.proname, [])
      byName.get(row.proname)!.push(row.prosrc)
    }

    // The four session readers, and then everything that reaches one of them.
    const derived = new Set(["uid", "jwt", "email", "role"])
    for (let pass = 0; pass < 8; pass += 1) {
      for (const [name, sources] of byName) {
        if (derived.has(name)) continue
        if (sources.some((src) => [...derived].some((d) => new RegExp(`\\b${d}\\s*\\(`).test(src)))) {
          derived.add(name)
        }
      }
    }

    const bogus: string[] = []
    for (const source of CALLER_DERIVED) {
      const bare = source.replace(/^.*\./, "")
      if (!byName.has(bare)) {
        bogus.push(`${source} names nothing in app, public or auth`)
        continue
      }
      if (!derived.has(bare)) {
        bogus.push(`${source} exists and never reaches the session, so it proves nothing`)
      }
    }
    expect(
      bogus,
      "CALLER_DERIVED is the positive half of rule B and it fails silently: a name that resolves to nothing simply stops matching"
    ).toEqual([])
  })

  it("resolves who is asking, rather than answering about whatever it is handed", async () => {
    const found = await idTakingFunctions()
    const blind = found.filter(
      (f) => !CALLER_DERIVED.some((source) => f.prosrc.includes(source))
    )
    expect(
      blind.map((f) => f.sig),
      "this function is handed an id and never looks at the session: it answers the same for everybody"
    ).toEqual([])
  })

  it("either takes only uuids, so the probe below can call it, or is named as probed by hand", async () => {
    const found = await idTakingFunctions()
    const unprobed = found
      .filter((f) => !f.all_uuid)
      .map((f) => f.sig)
      .filter((sig) => PROBED_BY_HAND[sig] === undefined)
    expect(
      unprobed,
      "a new function takes an id and a non-uuid argument, so nothing here can probe it automatically: write it a foreign-scope probe and name that probe in PROBED_BY_HAND"
    ).toEqual([])

    // Stale entries fail too: an entry for a function that is gone is a probe
    // nobody is running against anything.
    const present = new Set(found.map((f) => f.sig))
    expect(
      Object.keys(PROBED_BY_HAND).filter((sig) => !present.has(sig)),
      "PROBED_BY_HAND names a function that no longer exists or is no longer client-callable"
    ).toEqual([])
  })

  it("has the hand-written probe every entry claims, in the file it names", async () => {
    /**
     * The claim each of these nine entries makes is "somebody wrote this one a
     * foreign-scope probe, over there". Nothing checked that the file still
     * exists or still mentions the function, so an entry survived a probe being
     * deleted, renamed or moved — and an entry naming a probe nobody runs is the
     * same hole as an entry naming a gate nobody has.
     *
     * Read from disk rather than imported: importing a test file from a test
     * file runs its whole suite a second time.
     */
    const files = new Set(await readdir(SUITE_DIR))

    // Most of these are probed THROUGH a policy rather than by name: nothing in
    // portal-isolation.test.ts says "document_visible_to_owner", it selects from
    // public.documents as one landlord and then as another, and the policy calls
    // the helper. So a claim counts as met if the file names the function, OR if
    // the function is named in a live policy and the file works that policy's
    // table. What it can no longer be is unmet in both senses — a helper nothing
    // reaches, excused by a file that never touches it.
    const policyTables = new Map<string, Set<string>>()
    for (const row of await query<{ relname: string; expr: string }>(
      `select c.relname,
              coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' ||
              coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') as expr
         from pg_policy p
         join pg_class c on c.oid = p.polrelid
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'`
    )) {
      for (const m of row.expr.matchAll(/\bapp\.([a-z_]+)\s*\(/g)) {
        if (!policyTables.has(m[1])) policyTables.set(m[1], new Set())
        policyTables.get(m[1])!.add(row.relname)
      }
    }

    const missing: string[] = []
    let claims = 0

    for (const [sig, reason] of Object.entries(PROBED_BY_HAND)) {
      expect(reason.length, `${sig} is allow-listed with no reason`).toBeGreaterThan(30)
      const named = [...reason.matchAll(/\b([a-z0-9-]+\.test\.ts)\b/g)].map((m) => m[1])
      expect(named.length, `${sig} names no file that probes it`).toBeGreaterThan(0)

      const bare = sig.replace(/^.*\./, "").replace(/\(.*$/, "")
      const tables = policyTables.get(bare) ?? new Set<string>()
      let covered = false
      for (const file of named) {
        claims += 1
        if (!files.has(file)) {
          missing.push(`${sig} names ${file}, which is not in this directory`)
          continue
        }
        const body = await readFile(join(SUITE_DIR, file), "utf8")
        if (body.includes(bare)) covered = true
        else if ([...tables].some((table) => body.includes(`public.${table}`))) covered = true
      }
      if (!covered) {
        missing.push(
          `${sig}: it is named in no live policy and none of the files it names mentions ${bare}, so nothing exercises it`
        )
      }
    }
    expect(claims).toBeGreaterThan(8)
    expect(
      missing,
      "PROBED_BY_HAND excuses a function from the generic probe by pointing at a hand-written one that is not there"
    ).toEqual([])
  })

  it("refuses a scope the caller does not hold, by execution, for every one it can call", async () => {
    /**
     * The half that cannot be read off the source. R4-9's guard read correctly
     * and returned NULL rather than false for exactly the caller it was written
     * to stop, and only execution caught it — so this calls every all-uuid
     * function with ids belonging to ANOTHER ORGANISATION, as two different
     * callers, and requires the answer to be anything except true.
     *
     * Every uuid argument is filled with the same foreign id, then with a
     * foreign entity id. Neither belongs to the caller under any reading, so a
     * true is a leak whatever the parameter was meant to be.
     */
    const found = (await idTakingFunctions()).filter((f) => f.all_uuid)
    expect(found.length, "nothing to probe: the generic probe has stopped selecting anything").toBeGreaterThan(2)

    const [home, away] = orgs
    const callers = [
      { label: "a property manager of the OTHER organisation", userId: home.user },
      { label: "a caller holding no organisation at all", userId: null as string | null },
    ]
    const foreignIds = [away.id, away.user, away.owner]

    const leaks: string[] = []
    for (const fn of found) {
      const name = fn.sig.replace(/\(.*$/, "")
      for (const foreignId of foreignIds) {
        const args = Array.from({ length: fn.arity }, (_, i) => `$${i + 1}`).join(", ")
        const params = Array.from({ length: fn.arity }, () => foreignId)
        for (const caller of callers) {
          let answer: unknown
          try {
            const rows = await asRole(
              db,
              caller.userId ? { userId: caller.userId } : { role: "authenticated" },
              (tx) => tx.query<{ v: unknown }>(`select ${name}(${args}) as v`, params)
            )
            answer = rows[0]?.v
          } catch {
            // A refusal is a refusal. Raising is a fine way to say no.
            continue
          }
          if (answer === true) leaks.push(`${fn.sig} answered true to ${caller.label}`)
        }
      }
    }
    expect(
      leaks,
      "a definer helper answered yes about an organisation the caller does not hold"
    ).toEqual([])
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// C. Nothing on a portal code path reaches the org-wide ladder
// ═══════════════════════════════════════════════════════════════════════════

describe("the ladder a portal code path is allowed to consult", () => {
  /**
   * R5-1b as a rule rather than as a repair.
   *
   * Round 4 moved portal invitations off the org-wide ladder onto the property
   * one and left `or app.has_org_role('owner')` standing beside it.
   * app.max_org_role() ranks a user by the highest role they hold on ANY product
   * the office runs, so the disjunct IS the org-wide ladder: a user whose only
   * role was ('daycare', 'owner') satisfied it, minted an owner_portal
   * invitation pointing at a property landlord, redeemed it, and read that
   * landlord's income, units, expenses and the tenant names behind them. The
   * narrowing narrowed nothing on the path it was written for.
   *
   * The distinction being asserted: a portal identity reaches a CUSTOMER'S OWN
   * RECORDS. Not the office's settings, not its billing — which is what §2 and
   * §7 give the org owner, and which is where an org-wide credential belongs.
   * A landlord's income and a tenant's payment history answer to the property
   * ladder and to nothing else.
   *
   * 0006 asserts this from a HARDCODED list of fifteen root function names. This
   * asserts it from the POLICIES: a policy is a portal policy if its expression
   * names any portal resolver, and every function that expression mentions is a
   * root. A portal policy added in step 2 over a new table is therefore covered
   * on the day it is written, and so is a helper renamed out from under the
   * hardcoded list.
   */
  const PORTAL_RESOLVERS = [
    "owner_ids_for_current_user",
    "owner_id_for_current_user",
    "owned_building_ids",
    "owned_unit_ids",
    "owner_visible_unit_ids",
    "owner_visible_building_ids",
    "tenant_ids_for_current_user",
    "tenant_id_for_current_user",
    "tenant_contract_ids",
    "tenant_unit_ids",
    "tenant_building_ids",
    "portal_org_ids",
    "portal_product_is_writable",
    "tenant_can_read_utility_bill",
    "document_visible_to_owner",
    "document_visible_to_tenant",
    "can_read_owner_scope",
  ] as const

  const ORG_WIDE = ["has_org_role", "max_org_role", "can_write_shared"] as const

  const portalPattern = `(${PORTAL_RESOLVERS.join("|")})`
  /** Postgres word boundaries. \m and \M mean nothing in a JavaScript regex. */
  const orgWidePattern = `\\m(${ORG_WIDE.join("|")})\\M`
  const orgWideInJs = new RegExp(`\\b(${ORG_WIDE.join("|")})\\b`)

  const portalPolicies = () =>
    query<{ relname: string; polname: string; expr: string }>(
      `select c.relname, p.polname,
              coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' ||
              coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') as expr
         from pg_policy p
         join pg_class c on c.oid = p.polrelid
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and (coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' ||
               coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) ~ $1
        order by 1, 2`,
      [portalPattern]
    )

  it("finds the portal policies at all, so the walk below is not over an empty set", async () => {
    const policies = await portalPolicies()
    expect(policies.length).toBeGreaterThan(10)
  })

  it("builds both patterns out of names that still exist", async () => {
    // Both lists here are used as PATTERNS, and a pattern built from a name
    // nobody has renamed is indistinguishable from a pattern built from a name
    // everybody has: the walk simply matches less and reports nothing. The whole
    // rule would go quiet without a single assertion changing.
    const present = await query<{ proname: string }>(
      `select distinct p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = any ($1::text[])`,
      [[...OUR_SCHEMAS]]
    ).then((rows) => new Set(rows.map((r) => r.proname)))

    expect(
      [...PORTAL_RESOLVERS].filter((name) => !present.has(name)),
      "a portal resolver named here no longer exists, so every policy that resolves through it has dropped out of this rule"
    ).toEqual([])
    expect(
      [...ORG_WIDE].filter((name) => !present.has(name)),
      "an org-wide credential named here no longer exists, so the rule now looks for something nothing can carry"
    ).toEqual([])
  })

  it("has no portal policy that names an org-wide credential in its own expression", async () => {
    // The R5-1b shape at its simplest: a single expression carrying a portal
    // disjunct and an org-wide one side by side, where the OR makes the wider of
    // the two the real rule.
    const offenders = (await portalPolicies()).filter((p) => orgWideInJs.test(p.expr))
    expect(
      offenders.map((p) => `${p.relname}.${p.polname}`),
      "a policy on a portal path reads the ladder of every product the office runs"
    ).toEqual([])
  })

  it("reaches no helper that consults it, however many calls down", async () => {
    /**
     * The transitive half. R5-1b was two levels down from the policy — the
     * policy named app.can_reach_invitation(), which called
     * app.can_reach_portal_invitation(), which carried the disjunct — and
     * reading the policies alone would have missed it.
     *
     * The edge is "the body of A mentions the name of B", which OVER-
     * approximates: it follows a name that appears in a comment or inside a
     * string literal too. Over-approximating is the right direction for a check
     * whose failure mode is a customer's records — it can walk too far, never
     * stop short — and a false positive here costs somebody a rename.
     */
    const rows = await query<{ sig: string; depth: number }>(
      `with recursive portal_expr as (
         select coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' ||
                coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') as expr
           from pg_policy p
           join pg_class c on c.oid = p.polrelid
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public'
            and (coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' ||
                 coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) ~ $1
       ),
       roots as (
         select distinct f.oid, 0 as depth
           from pg_proc f
           join pg_namespace fn on fn.oid = f.pronamespace
           join portal_expr pe on pe.expr ~ ('\\m' || f.proname || '\\M')
          where fn.nspname = any ($3::text[])
       ),
       reached as (
         select oid, depth from roots
         union
         select callee.oid, r.depth + 1
           from reached r
           join pg_proc caller on caller.oid = r.oid
           join pg_proc callee on callee.oid <> caller.oid
           join pg_namespace cn on cn.oid = callee.pronamespace
          where cn.nspname = any ($3::text[])
            and r.depth < 8
            and caller.prosrc ~ ('\\m' || callee.proname || '\\M')
       )
       select p.oid::regprocedure::text as sig, min(x.depth) as depth
         from reached x
         join pg_proc p on p.oid = x.oid
        where p.prosrc ~ $2
        group by 1
        order by 1`,
      [portalPattern, orgWidePattern, [...OUR_SCHEMAS]]
    )

    expect(
      rows.map((r) => `${r.sig} (${r.depth} call(s) from a portal policy)`),
      "this helper is reachable from a portal policy and consults the org-wide ladder. A portal identity reaches a customer's own records, so it answers to the product ladder and to nothing else."
    ).toEqual([])
  })

  it("walks far enough to have found R5-1b, which was two levels down", async () => {
    // The walk has to be shown to REACH things, or "no offenders" is a walk that
    // stopped at the roots. The property-ladder helper the portal path resolves
    // through sits below the policy expression, so it must appear.
    const rows = await query<{ sig: string; depth: number }>(
      `with recursive portal_expr as (
         select coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' ||
                coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') as expr
           from pg_policy p
           join pg_class c on c.oid = p.polrelid
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public'
            and (coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' ||
                 coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) ~ $1
       ),
       roots as (
         select distinct f.oid, 0 as depth
           from pg_proc f
           join pg_namespace fn on fn.oid = f.pronamespace
           join portal_expr pe on pe.expr ~ ('\\m' || f.proname || '\\M')
          where fn.nspname = any ($2::text[])
       ),
       reached as (
         select oid, depth from roots
         union
         select callee.oid, r.depth + 1
           from reached r
           join pg_proc caller on caller.oid = r.oid
           join pg_proc callee on callee.oid <> caller.oid
           join pg_namespace cn on cn.oid = callee.pronamespace
          where cn.nspname = any ($2::text[])
            and r.depth < 8
            and caller.prosrc ~ ('\\m' || callee.proname || '\\M')
       )
       select p.oid::regprocedure::text as sig, min(x.depth) as depth
         from reached x join pg_proc p on p.oid = x.oid
        group by 1`,
      [portalPattern, [...OUR_SCHEMAS]]
    )

    const byName = new Map(rows.map((r) => [r.sig.replace(/\(.*$/, ""), Number(r.depth)]))
    // Roots.
    expect(byName.has("app.owner_ids_for_current_user")).toBe(true)
    // Reached only by following a call out of a root.
    expect(byName.has("app.current_org_id")).toBe(true)
    expect(rows.some((r) => Number(r.depth) >= 1)).toBe(true)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// D. Every client-readable relation, column by column
// ═══════════════════════════════════════════════════════════════════════════

/**
 * The categories a client is not entitled to READ, expressed by column NAME so
 * a table created in build step 2 that follows this schema's own conventions is
 * covered on the day it is created — and each with the SCOPE it applies in,
 * because the categories are not all absolute.
 */
type ReadableColumn = {
  relname: string
  relkind: string
  attname: string
  role: string
  portal_reachable: boolean
}

describe("what a client token can read, column by column", () => {
  /**
   * Every column of every relation that anon or authenticated may select,
   * carrying whether a PORTAL identity can reach that relation. Portal
   * reachability is derived — from the policies for a table, from the view
   * definition for a view — never listed, because the answer changes the moment
   * somebody adds a portal policy and nobody will come back here to say so.
   */
  const PORTAL_RESOLVER_PATTERN =
    "(owner_ids_for_current_user|owner_id_for_current_user|owned_building_ids|" +
    "owned_unit_ids|owner_visible_unit_ids|owner_visible_building_ids|" +
    "tenant_ids_for_current_user|tenant_id_for_current_user|tenant_contract_ids|" +
    "tenant_unit_ids|tenant_building_ids|portal_org_ids|portal_product_is_writable|" +
    "tenant_can_read_utility_bill|document_visible_to_owner|document_visible_to_tenant|" +
    "can_read_owner_scope)"

  const readableColumns = () =>
    query<ReadableColumn>(
      `select c.relname, c.relkind, a.attname, g.role,
              case
                when c.relkind in ('v', 'm')
                  then pg_get_viewdef(c.oid, true) ~ $1
                else exists (
                  select 1 from pg_policy p
                   where p.polrelid = c.oid
                     and (coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' ||
                          coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) ~ $1
                )
              end as portal_reachable
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
         cross join lateral unnest(array['anon', 'authenticated']) as g(role)
        where n.nspname = 'public'
          and c.relkind in ('r', 'p', 'v', 'm')
          and c.relname <> $2
          and has_column_privilege(g.role, c.oid, a.attnum, 'select')
        order by 1, 3, 4`,
      [PORTAL_RESOLVER_PATTERN, ANON_FUNNEL]
    )

  const show = (rows: ReadableColumn[]) =>
    [...new Set(rows.map((r) => `${r.relname}.${r.attname} (readable by ${r.role})`))]

  it("is a surface worth checking, and anon holds none of it", async () => {
    const rows = await readableColumns()
    expect(rows.length).toBeGreaterThan(300)
    expect(new Set(rows.map((r) => r.relname)).size).toBeGreaterThan(20)
    expect(
      show(rows.filter((r) => r.role === "anon")),
      "anon reads a column of something other than the marketing lead form"
    ).toEqual([])
    // …and the portal derivation actually derived something, or every rule
    // scoped by it is vacuous.
    expect(rows.filter((r) => r.portal_reachable).length).toBeGreaterThan(20)
  })

  // ── category 1: bearer secrets ────────────────────────────────────────────

  /**
   * A token, a password, a secret or an encrypted credential is not readable by
   * a client anywhere, on any relation, under any ladder. There is no version of
   * "a manager may see the invitation token" that is safe: the token IS the
   * invitation, and whoever reads it can redeem it as the person it was
   * addressed to. This is the column-grant half of R5-1a.
   */
  const SECRET = /(token|secret|password|passcode|api_key|credential|_encrypted$)/i

  const SECRET_ALLOWED: Record<string, string> = {
    "payment_gateway_connections.credentials_fingerprint":
      "a fingerprint OF the credential and not the credential: it exists so the office can tell which key is installed without being able to use it. The check below requires the encrypted columns beside it to be unreadable, which is what makes the distinction real rather than a naming convention.",
  }

  it("hands a client no token, secret or encrypted credential, on any relation", async () => {
    const rows = await readableColumns()
    const offenders = rows.filter(
      (r) =>
        SECRET.test(r.attname) && SECRET_ALLOWED[`${r.relname}.${r.attname}`] === undefined
    )
    expect(
      show(offenders),
      "a bearer secret is readable from a browser token"
    ).toEqual([])
  })

  it("earns the fingerprint exception by keeping the credential itself unreadable", async () => {
    const rows = await readableColumns()
    for (const key of Object.keys(SECRET_ALLOWED)) {
      const [relname] = key.split(".")
      expect(
        rows.some((r) => `${r.relname}.${r.attname}` === key),
        `${key} is allow-listed and is not readable, so the exception is stale`
      ).toBe(true)

      // The claim the exception rests on: the real credential columns on the
      // same table are readable by nobody.
      const encrypted = await query<{ attname: string; readable: boolean }>(
        `select a.attname,
                (has_column_privilege('authenticated', c.oid, a.attnum, 'select')
                 or has_column_privilege('anon', c.oid, a.attnum, 'select')) as readable
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
          where n.nspname = 'public' and c.relname = $1 and a.attname like '%\\_encrypted'`,
        [relname]
      )
      expect(encrypted.length, `${relname} has no encrypted column to protect`).toBeGreaterThan(0)
      expect(
        encrypted.filter((e) => e.readable).map((e) => `${relname}.${e.attname}`)
      ).toEqual([])

      // …and by execution, which is the half has_column_privilege() cannot show:
      // the fingerprint is selectable from a real client token and the
      // credential beside it raises rather than returning null.
      await asRole(db, { userId: orgs[0].user }, (tx) =>
        tx.query(`select credentials_fingerprint from public.${relname}`)
      )
      for (const column of encrypted) {
        let refused = false
        try {
          await asRole(db, { userId: orgs[0].user }, (tx) =>
            tx.query(`select ${column.attname} from public.${relname}`)
          )
        } catch (error) {
          refused = /permission denied/i.test((error as Error).message)
        }
        expect(
          refused,
          `${relname}.${column.attname} came back to a client token, and the fingerprint exception rests on it not doing that`
        ).toBe(true)
      }
    }
  })

  // ── category 2: §15 identity documents and bank details ───────────────────

  /**
   * §15: civil ID, passport number and bank details are read by Owner and
   * Manager, never by Staff. Staff and Manager are the SAME database role — the
   * ladder is in the policy, not in the grant — so the only way a column grant
   * can express "not Staff" is to withhold the column from every client token
   * and hand it back through a manager-gated view.
   *
   * Absolute, then, with exactly two named exceptions, and both are checked for
   * the gate their exception rests on.
   */
  const IDENTITY_DOCUMENT = /^(civil_id|passport_number|national_id|bank_account|iban)$/i

  const IDENTITY_ALLOWED: Record<string, string> = {
    owners_sensitive:
      "the manager-gated view §15 asks for: security_invoker = false so it can project a column the caller has no grant on, with app.has_product_role('property','manager') in its own predicate",
    tenants_sensitive: "the same shape on the same rung, for a tenant's civil ID and passport",
  }

  it("hands a client no identity document or bank detail off any table", async () => {
    const rows = await readableColumns()
    const offenders = rows.filter(
      (r) => IDENTITY_DOCUMENT.test(r.attname) && IDENTITY_ALLOWED[r.relname] === undefined
    )
    expect(
      show(offenders),
      "§15 identity or bank data is readable without passing the manager gate"
    ).toEqual([])
  })

  it("earns both identity exceptions with the manager gate they claim", async () => {
    for (const view of Object.keys(IDENTITY_ALLOWED)) {
      const [row] = await query<{ def: string; kind: string }>(
        `select pg_get_viewdef(c.oid, true) as def, c.relkind as kind
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relname = $1`,
        [view]
      )
      expect(row, `${view} is allow-listed and does not exist`).toBeDefined()
      expect(row.kind, `${view} is allow-listed and is not a view`).toBe("v")
      expect(
        row.def,
        `${view} no longer carries the property-manager gate its exception rests on`
      ).toMatch(/has_product_role\('property'::product, 'manager'::product_role\)/)
      expect(row.def, `${view} no longer carries the organisation scope`).toMatch(
        /current_org_id\(\)/
      )
    }
  })

  it("earns them again by execution: the gate opens for a manager and for nobody else", async () => {
    /**
     * The definition check above reads the gate out of pg_get_viewdef, which is
     * the same class of evidence as the allow-list comment itself — a sentence
     * about the schema. These two views are the ONLY way §15 identity documents
     * reach a client at all, so the claim is worth having in the form that
     * cannot be true on paper and false in practice.
     *
     * [home, away] rather than one organisation: a view that had lost its
     * org_id scope would still hand a manager "a row", and only a second office
     * shows that it is the right one.
     */
    const [home, away] = orgs
    const rowsFor = (view: string, userId: string) =>
      asRole(db, { userId }, (tx) =>
        tx.query<{ org_id: string; civil_id: string | null }>(
          `select org_id, civil_id from public.${view}`
        )
      )

    for (const view of Object.keys(IDENTITY_ALLOWED)) {
      const manager = await rowsFor(view, home.user)
      expect(manager.length, `${view} shows its own office's manager nothing`).toBeGreaterThan(0)
      expect(manager.every((r) => r.org_id === home.id)).toBe(true)
      expect(
        manager.some((r) => r.civil_id !== null),
        `${view} is projecting the §15 column as null, so this proves nothing`
      ).toBe(true)

      expect(
        await rowsFor(view, home.stranger),
        `${view} hands §15 identity data to a colleague holding no product role, which is the whole of what the manager gate is for`
      ).toHaveLength(0)

      // The other office's manager reads their OWN office's row and none of
      // this one's: a view that had lost `org_id = app.current_org_id()` would
      // still hand each manager "a row", so the assertion is about whose.
      const otherOffice = await rowsFor(view, away.user)
      expect(otherOffice.length).toBeGreaterThan(0)
      expect(
        otherOffice.filter((r) => r.org_id === home.id),
        `${view} reaches across organisations: a manager of another office read this one's §15 data`
      ).toEqual([])
    }
  })

  // ── category 3: what the office says to itself ────────────────────────────

  /**
   * R5-3, generalised.
   *
   * The office writes things about its customers that are not FOR its customers:
   * a private note on a tenant, which vendor attended and what they charged,
   * who the request was assigned to, who is being billed. §2 keeps expense
   * vendors and amounts out of the STAFF role entirely; the same vendor
   * relationship and the same money reached the TENANT through
   * maintenance_requests, in the portal the office pays Lucent to look
   * professional in.
   *
   * Not absolute, and the scope is the interesting part: `notes` on cheques and
   * on expenses stays readable, because no portal policy admits a landlord or a
   * tenant to either table and the office reading its own notes is the point of
   * writing them. The rule is therefore scoped to PORTAL-REACHABLE relations —
   * derived per relation, so a portal policy added over cheques in step 2 makes
   * cheques.notes a violation on the day the policy lands, with no edit here.
   */
  const OFFICE_PRIVATE =
    /^(notes|internal_notes|resolution_note|.*_note|assigned_to|vendor_name|vendor_phone|cost_baisa|billable_to|margin_baisa|commission_baisa)$/i

  it("says nothing to a portal identity that the office said to itself", async () => {
    const rows = await readableColumns()
    const offenders = rows.filter((r) => r.portal_reachable && OFFICE_PRIVATE.test(r.attname))
    expect(
      show(offenders),
      "a relation a landlord or a tenant can reach exposes the office's own side of the record"
    ).toEqual([])
  })

  it("still lets the office read its own notes where no portal identity reaches", async () => {
    // The control. Without it, "no violations" would also be true of a schema
    // that had withheld every note from everybody, which is a different and
    // wrong outcome — and it proves the category regex matches something.
    const rows = await readableColumns()
    const kept = rows.filter((r) => !r.portal_reachable && OFFICE_PRIVATE.test(r.attname))
    expect(kept.length).toBeGreaterThan(0)
  })

  // ── category 4: Lucent's commercial relationship with the office ──────────

  /**
   * §11 and §6. What Lucent sells the office — the subscription, the unit rate,
   * the billing period, the grace period — and what routes a browser to it —
   * slug, custom_domain — is between the office's owner and Lucent. A TENANT of
   * a property office was reading all of it off the organizations row:
   * billed_units = 24, unit_rate_baisa = 650, the subscription status, the CR
   * and VAT numbers. A policy cannot hide a column, so the fix was a column
   * grant plus public.org_branding, and this is the rule that keeps it.
   */
  const COMMERCIAL =
    /^(subscription_status|billed_units|unit_rate_baisa|billing_cycle|trial_ends_at|grace_period_ends_at|current_period_start|current_period_end|slug|custom_domain|billed_quantity)$/i

  it("tells a portal identity nothing about what the office pays Lucent", async () => {
    const rows = await readableColumns()
    const offenders = rows.filter((r) => r.portal_reachable && COMMERCIAL.test(r.attname))
    expect(
      show(offenders),
      "a customer's customer can read Lucent's commercial terms with the customer"
    ).toEqual([])
  })

  // ── category 5: a derived column is only as closed as its sources ─────────

  it("exposes no generated column whose sources are withheld from the same reader", async () => {
    /**
     * The category with no allow-list, because it is derived from the mechanism
     * rather than from a name.
     *
     * 0005 builds six search_tsv columns as STORED GENERATED columns, and a
     * tsvector prints its lexemes in plain text — so tenants.search_tsv is
     * civil_id and passport_number in a different shape, and owners.search_tsv
     * is civil_id again. 0006 withholds all four of those, and it says so in a
     * comment; a comment is not a check.
     *
     * The rule generalises past search_tsv to anything the database computes
     * from something else: a generated column may be readable only if EVERY
     * column its expression names is readable to the same role on the same
     * relation. contracts.search_tsv passes — it is built from contract_number
     * and attestation_number, both of which the office reads — and that is the
     * control that keeps this from being a blanket ban on generated columns.
     */
    const generated = await query<{ relname: string; attname: string; expr: string }>(
      `select c.relname, a.attname, pg_get_expr(d.adbin, d.adrelid) as expr
         from pg_attribute a
         join pg_class c on c.oid = a.attrelid
         join pg_namespace n on n.oid = c.relnamespace
         join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where n.nspname = 'public' and a.attgenerated <> '' and not a.attisdropped
        order by 1, 2`
    )
    expect(generated.length, "no generated columns found, so this rule checks nothing").toBeGreaterThan(3)

    const columnsOf = await query<{ relname: string; attname: string }>(
      `select c.relname, a.attname
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
        where n.nspname = 'public' and c.relkind in ('r', 'p')`
    )
    const tableColumns = new Map<string, Set<string>>()
    for (const row of columnsOf) {
      if (!tableColumns.has(row.relname)) tableColumns.set(row.relname, new Set())
      tableColumns.get(row.relname)!.add(row.attname)
    }

    const readable = new Set(
      (await readableColumns()).map((r) => `${r.role}:${r.relname}.${r.attname}`)
    )

    const leaks: string[] = []
    for (const gen of generated) {
      // Every identifier in the expression that is a real column of the table.
      const sources = [...new Set([...gen.expr.matchAll(/\b([a-z_][a-z0-9_]*)\b/gi)].map((m) => m[1]))]
        .filter((name) => tableColumns.get(gen.relname)?.has(name))
        .filter((name) => name !== gen.attname)
      expect(
        sources.length,
        `no source columns parsed out of ${gen.relname}.${gen.attname}, so this check is blind to it`
      ).toBeGreaterThan(0)

      for (const role of CLIENT_ROLES) {
        if (!readable.has(`${role}:${gen.relname}.${gen.attname}`)) continue
        const withheld = sources.filter((s) => !readable.has(`${role}:${gen.relname}.${s}`))
        if (withheld.length > 0) {
          leaks.push(
            `${gen.relname}.${gen.attname} is readable by ${role} and is computed from ${withheld.join(", ")}, which are not`
          )
        }
      }
    }
    expect(
      leaks,
      "a derived column hands back the value of a column that was deliberately withheld"
    ).toEqual([])
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// D (second half). Every client-readable TABLE names the columns it grants
// ═══════════════════════════════════════════════════════════════════════════

describe("the shape of a client SELECT grant", () => {
  /**
   * `grant select on public.X to authenticated` is the shape that produced the
   * §11 leak and R5-3, and it will produce the next one: it is not a decision,
   * it is the absence of one, and it silently adopts whatever column the next
   * migration adds to X. `grant select (a, b, c) on public.X` is a list somebody
   * wrote, and a column added later is withheld until they widen it.
   *
   * So a client-readable TABLE names its columns — or it is allow-listed, and
   * the allow-list entry has to make the claim that the enumeration would have
   * been protecting: THIS TABLE CARRIES NO COLUMN IN ANY WITHHELD CATEGORY. That
   * claim is checked below against the same four category patterns rule D uses,
   * so an entry here stops being valid the moment somebody adds a `notes` column
   * to the table it names.
   *
   * VIEWS are not in scope and deliberately so: a view's column list IS the
   * enumeration — it was written out by hand in the CREATE VIEW — and requiring
   * a column grant on top of it would be asking for the same list twice.
   */
  const TABLE_WIDE_SELECT_ALLOWED: Record<string, string> = {
    audit_log:
      "the evidence table. Every column of an audit row is the record, and which rows a caller sees is app.can_read_audit_entity() row by row. THE SENTENCE THAT USED TO BE HERE ENDED '…gated on the ladder of the entity each row witnesses', AND NOTHING CHECKED THAT THE LADDER IT NAMES MATCHES THE BASE TABLE'S — which is how R6-1 lived through 355 tests. What is checked, and where: audit-ladder.test.ts runs real queries as the whole seeded cast and requires the readers of each entity_type's audit rows to be a SUBSET of the readers of the row it witnesses, deriving the population from pg_trigger. The half of that claim this catalogue file can see is asserted below: the policy exists, and it hands the helper the witnessed row rather than the entity_type alone",
    checkout_requests:
      "the admin checkout queue (0041 §1): a purchase request is addressed TO Lucent — a buyer's name, email, phone and plan ask, no org_id, no customer record, no column in any withheld category. Table-wide SELECT is safe because the one read policy, checkout_requests_admin_select, scopes every row to app.is_platform_admin(): a signed-in customer holds the grant and reads zero rows, which audit-ladder.test.ts proves by execution against the whole office cast. The anon INSERT stays column-named and insert-only",
    cheques:
      "the office's own cheque book. No portal policy admits a landlord or a tenant, so the office reads its own notes and bounce reasons",
    documents:
      "pointer rows: url, name, size, mime type, category and two visibility flags. Which document a portal identity reaches is app.document_visible_to_owner/tenant plus the flag, row by row",
    expenses:
      "vendors and amounts, which §2 keeps out of the Staff role — by POLICY (expenses_manager_select), because staff and manager are one database role and a grant cannot tell them apart",
    notifications:
      "self-addressed messages: notifications_self_select is user_id = auth.uid(), so every column of every visible row was addressed to the reader",
    org_settings:
      "the office's numbering and preferences, owner-only for writes and org-member for reads. The two counters are off the WRITE lists, which is the half that mattered (R4-4)",
    payment_webhook_events:
      "raw provider callbacks, owner-only and read-only to every client. The credentials that signed them live on payment_gateway_connections, which is column-enumerated",
    subscription_invoice_lines: "Lucent's billing of the office (§11), owner-only",
    subscription_invoices: "as above: the office reads its own invoices whole",
    unit_count_snapshots: "what Lucent bills on, owner-only, append-only",
    user_product_roles:
      "the join between the two ladders: org, user, product, role and who granted it. There is nothing on the row to withhold, and the office reading its own roster is §4",
    users:
      "the payroll. One person, one row; a colleague's name, email and phone are what the team screen is FOR. Identity and organisation are off the UPDATE list (R4-10), which is the half a grant can express",
  }

  /**
   * The same four category patterns rule D applies — and, crucially, with the
   * same SCOPES. Two of the four are absolute and two are conditional on a
   * portal identity being able to reach the relation, and re-stating them here
   * in a stricter form than rule D uses would make this test disagree with the
   * rule it exists to back up: cheques.notes and expenses.notes are readable on
   * purpose, because no portal policy admits anybody to either table.
   */
  const WITHHELD_CATEGORY: Array<{ label: string; pattern: RegExp; portalOnly: boolean }> = [
    {
      label: "a bearer secret",
      pattern: /(token|secret|password|passcode|api_key|credential|_encrypted$)/i,
      portalOnly: false,
    },
    {
      label: "a §15 identity document",
      pattern: /^(civil_id|passport_number|national_id|bank_account|iban)$/i,
      portalOnly: false,
    },
    {
      label: "the office's own side of the record",
      pattern:
        /^(notes|internal_notes|resolution_note|.*_note|assigned_to|vendor_name|vendor_phone|cost_baisa|billable_to|margin_baisa|commission_baisa)$/i,
      portalOnly: true,
    },
    {
      label: "Lucent's commercial terms",
      pattern:
        /^(subscription_status|billed_units|unit_rate_baisa|billing_cycle|trial_ends_at|grace_period_ends_at|current_period_start|current_period_end|slug|custom_domain|billed_quantity)$/i,
      portalOnly: true,
    },
  ]

  const PORTAL_RESOLVER_PATTERN =
    "(owner_ids_for_current_user|owner_id_for_current_user|owned_building_ids|" +
    "owned_unit_ids|owner_visible_unit_ids|owner_visible_building_ids|" +
    "tenant_ids_for_current_user|tenant_id_for_current_user|tenant_contract_ids|" +
    "tenant_unit_ids|tenant_building_ids|portal_org_ids|portal_product_is_writable|" +
    "tenant_can_read_utility_bill|document_visible_to_owner|document_visible_to_tenant|" +
    "can_read_owner_scope)"

  const tableWideReaders = () =>
    query<{ relname: string; role: string; portal_reachable: boolean }>(
      `select c.relname, g.role,
              exists (
                select 1 from pg_policy p
                 where p.polrelid = c.oid
                   and (coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' ||
                        coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')) ~ $2
              ) as portal_reachable
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         cross join lateral unnest(array['anon', 'authenticated']) as g(role)
        where n.nspname = 'public'
          and c.relkind in ('r', 'p')
          and c.relname <> $1
          and has_table_privilege(g.role, c.oid, 'select')
        order by 1, 2`,
      [ANON_FUNNEL, PORTAL_RESOLVER_PATTERN]
    )

  it("names its columns on every client-readable table, or is allow-listed", async () => {
    const rows = await tableWideReaders()
    // has_table_privilege() answers for the TABLE-level privilege ONLY and is
    // false when the privilege is held column by column, which is exactly the
    // distinction being asserted. has_any_column_privilege() is the function
    // that conflates them.
    const offenders = rows.filter((r) => TABLE_WIDE_SELECT_ALLOWED[r.relname] === undefined)
    expect(
      [...new Set(offenders.map((r) => `${r.relname} (to ${r.role})`))],
      "a table-wide SELECT grant adopts whatever column the next migration adds. Name the columns, or add the table to TABLE_WIDE_SELECT_ALLOWED with the reason it has nothing to withhold."
    ).toEqual([])
  })

  it("proves every allow-list entry: the table really does carry nothing to withhold", async () => {
    const rows = await tableWideReaders()
    const byName = new Map(rows.map((r) => [r.relname, r]))
    const violations: string[] = []

    for (const [table, reason] of Object.entries(TABLE_WIDE_SELECT_ALLOWED)) {
      expect(reason.length, `${table} is allow-listed with no reason`).toBeGreaterThan(30)
      const row = byName.get(table)
      expect(row, `${table} is allow-listed for a table-wide SELECT grant it no longer has`).toBeDefined()

      const columns = await query<{ attname: string }>(
        `select a.attname
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
          where n.nspname = 'public' and c.relname = $1
          order by a.attnum`,
        [table]
      )
      expect(columns.length, `${table} is allow-listed and has no columns`).toBeGreaterThan(0)

      for (const column of columns) {
        for (const category of WITHHELD_CATEGORY) {
          if (category.portalOnly && !row!.portal_reachable) continue
          if (category.pattern.test(column.attname)) {
            violations.push(`${table}.${column.attname} is ${category.label}`)
          }
        }
      }
    }

    expect(
      violations,
      "a table allow-listed for a table-wide SELECT grant has grown a column in a withheld category: the reason on its allow-list entry has stopped being true"
    ).toEqual([])
  })

  it("would catch a portal policy landing on one of the allow-listed tables", async () => {
    // The scoping above is the part most likely to be read as a loophole, so it
    // is asserted rather than argued: two of the four categories only apply to a
    // relation a portal identity can reach, and the reason cheques.notes and
    // expenses.notes stay readable is that neither table admits one. If a step-2
    // migration gives cheques a tenant policy, that fact changes here, with no
    // edit to this file — and the entry stops being valid on the same day.
    const rows = await tableWideReaders()
    const conditional = rows.filter((r) => TABLE_WIDE_SELECT_ALLOWED[r.relname] !== undefined)
    expect(conditional.length).toBeGreaterThan(0)

    const withNotes = ["cheques", "expenses"]
    for (const table of withNotes) {
      const row = rows.find((r) => r.relname === table)
      expect(row, `${table} is no longer table-wide readable`).toBeDefined()
      expect(
        row!.portal_reachable,
        `${table} now admits a portal identity, so its table-wide SELECT grant hands them the office's notes`
      ).toBe(false)
    }
  })

  it("hands anon no table at all beyond the marketing funnel", async () => {
    const rows = await tableWideReaders()
    expect(rows.filter((r) => r.role === "anon").map((r) => r.relname)).toEqual([])
  })

  it("names a gate that is actually live, wherever an entry claims one", async () => {
    /**
     * R6-1's lesson applied to the prose. Half of these entries excuse a wide
     * grant by naming the thing that narrows it — app.can_read_audit_entity(),
     * expenses_manager_select, notifications_self_select,
     * app.document_visible_to_owner. A rename or a dropped policy turns every
     * one of those sentences into a description of something that no longer
     * exists, and the entry keeps reading as "this was considered".
     *
     * So: if an entry names a helper it must exist in `app`, and if it names a
     * policy that policy must be live ON THE TABLE THE ENTRY EXCUSES. An entry
     * that names nothing is not forced to — some of these tables are excused by
     * a fact about their columns rather than by a gate — but the reason still
     * has to survive the column check above.
     */
    const helperNames = await query<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app'`
    ).then((rows) => new Set(rows.map((r) => r.proname)))

    const policiesOn = new Map<string, Set<string>>()
    for (const row of await query<{ relname: string; polname: string }>(
      `select c.relname, p.polname from pg_policy p
         join pg_class c on c.oid = p.polrelid
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'`
    )) {
      if (!policiesOn.has(row.relname)) policiesOn.set(row.relname, new Set())
      policiesOn.get(row.relname)!.add(row.polname)
    }

    const dangling: string[] = []
    let named = 0
    for (const [table, reason] of Object.entries(TABLE_WIDE_SELECT_ALLOWED)) {
      for (const m of reason.matchAll(/\bapp\.([a-z_]+)\s*\(/g)) {
        named += 1
        if (!helperNames.has(m[1])) dangling.push(`${table} names app.${m[1]}(), which is gone`)
      }
      for (const m of reason.matchAll(/\b([a-z_]+_(?:select|insert|update|delete))\b/g)) {
        named += 1
        if (!policiesOn.get(table)?.has(m[1])) {
          dangling.push(`${table} names the policy ${m[1]}, which is not live on it`)
        }
      }
    }
    expect(named, "no entry names a gate at all, so this rule checks nothing").toBeGreaterThan(2)
    expect(
      dangling,
      "an allow-list entry excuses a table-wide SELECT grant by naming a gate that no longer exists"
    ).toEqual([])
  })

  it("proves the audit_log entry's own mechanism, which is where R6-1 hid", async () => {
    // The one claim this catalogue file can check about audit_log: the gate is
    // live, and it is HANDED THE WITNESSED ROW. Passing only the entity_type is
    // what made the drift possible — a ladder that cannot see which invitation
    // or which product it is deciding about can only restate the base table's
    // rule from memory, in a second dialect, which is exactly what drifted.
    // Whether the ladder it reaches MATCHES the base table's is not answerable
    // from the catalogue and is asserted by execution in audit-ladder.test.ts.
    const [policy] = await query<{ expr: string }>(
      `select coalesce(pg_get_expr(p.polqual, p.polrelid), '') as expr
         from pg_policy p
        where p.polrelid = 'public.audit_log'::regclass
          and p.polname = 'audit_log_manager_select'`
    )
    expect(policy, "audit_log_manager_select is gone and the entry still names it").toBeDefined()
    expect(policy.expr).toMatch(
      /can_read_audit_entity\([^)]*(after_json|before_json)/
    )

    const [fn] = await query<{ nargs: number; prosrc: string }>(
      `select p.pronargs as nargs, p.prosrc from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app' and p.proname = 'can_read_audit_entity'`
    )
    expect(Number(fn.nargs), "the gate is back to deciding from the entity_type alone").toBe(2)
    // The row-dependent branches delegate to the base tables' own helpers
    // rather than restating their rules.
    expect(fn.prosrc).toMatch(/can_reach_invitation\(/)
    expect(fn.prosrc).toMatch(/can_read_product_roles\(/)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// E. Every table carrying customer data carries a trail
// ═══════════════════════════════════════════════════════════════════════════

describe("the audit trail over customer data", () => {
  /**
   * §14 rule 6: these offices have to be able to prove what happened. Round 3
   * put the money tables under the trail — contracts, cheques, payments,
   * expenses — and round 5 added the three that decide WHO SOMEBODY IS: owners,
   * tenants and invitations, because the portal-identity seizure ran end to end
   * across all three and left ZERO rows in the evidence table. An invitation was
   * minted, a landlord's portal_user_id was overwritten, the real landlord was
   * evicted, and afterwards nothing anywhere in this database said any of it had
   * happened.
   *
   * The predicate is the whole catalogue: a table carries customer data if it
   * carries an org_id, because org_id is what makes a row somebody's — PLUS the
   * table those org_id columns point AT, read out of pg_constraint rather than
   * named. That second half is not a detail. public.organizations has no org_id
   * of its own, so an "every table with an org_id" predicate silently excludes
   * the office's own row — its name, its branding, its registration numbers and
   * its subscription — which is precisely the blind-spot-in-the-predicate shape
   * this whole file exists for.
   *
   * Everything without a trigger is named here with a reason, and the reasons
   * fall into three kinds:
   *
   *   (a) it IS the trail, or it is already immutable evidence;
   *   (b) it is Lucent's own platform surface, written under service_role;
   *   (c) a RESIDUAL — it should probably carry one and does not, with the
   *       compensating control named, and the control checked below.
   *
   * Tier (c) is the honest tier and it is deliberately small. An exception list
   * with no residuals on it means either a perfect schema or a list written to
   * make a test pass.
   */
  const AUDIT_EXEMPT: Record<string, { why: string; tier: "a" | "b" | "c" }> = {
    audit_log: {
      tier: "a",
      why: "it IS the trail. A trigger on it would witness itself, and there is no update or delete policy anywhere in 0006 for it — a row that can be rewritten is not evidence.",
    },
    payment_webhook_events: {
      tier: "a",
      why: "the raw provider callback, inserted once under service_role and never edited: it is already the immutable record of what the gateway said.",
    },
    unit_count_snapshots: {
      tier: "a",
      why: "append-only by construction — it exists to be the record of what Lucent billed on, and nothing updates a snapshot.",
    },
    organizations: {
      tier: "b",
      why: "the office's own row, whose platform columns are guarded by public.guard_organization_platform_columns() rather than by a policy, because with-check sees only the new row.",
    },
    org_products: {
      tier: "b",
      why: "which products the office has bought. Only org_products_platform_* may write it — an office cannot lift its own read_only lock — so every change is Lucent's, made under service_role.",
    },
    subscription_invoices: {
      tier: "b",
      why: "Lucent's billing of the office (§11): written by the platform, read by the office's owner.",
    },
    subscription_invoice_lines: { tier: "b", why: "as subscription_invoices above." },
    unit_archive_events: {
      tier: "b",
      why: "it IS a trail (0066): every archive and restore of a unit, written only by the units trigger under definer rights — no client write grant reaches it — and read by the office's managers.",
    },
    subscription_adjustments: {
      tier: "b",
      why: "as subscription_invoices above (0064): money the office owes Lucent between two invoices, written only by the billing functions (unarchive_unit, run_midterm_billing, the invoice core) under definer rights — no client write grant reaches it — and read by the office's owner.",
    },
    org_settings: {
      tier: "b",
      why: "the numbering counters, protected by something stronger than a trail: public.guard_org_numbering() refuses a rewind onto issued numbers from ANY role, service_role and the migration owner included.",
    },
    notifications: {
      tier: "b",
      why: "self-addressed messages. notifications_self_select is user_id = auth.uid() and the recipient is meant to delete their own history, so a permanent copy of every one would be the privacy defect rather than the control.",
    },
    payment_gateway_connections: {
      tier: "b",
      why: "the office's merchant account. The credentials are in neither the read nor the write grant, created_by is stamped from the session, and the client's whole UPDATE surface is three flags.",
    },
    dashboard_org_metrics: {
      tier: "b",
      why: "a derived precompute cache (0015, §13), not a customer-authored record. Every column is recomputed from the live tables by public.refresh_dashboard_metrics(), which is granted to service_role only; the client holds no insert, update or delete grant on it, so there is nothing a client authored here to witness. The figures it summarises are audited on the tables they come from.",
    },
    dashboard_metric_daily: {
      tier: "b",
      why: "the point-in-time history behind the dashboard deltas (0015), written only by public.refresh_dashboard_metrics() under service_role. No client write grant exists, so no client-authored change to it can occur; the underlying rent-charge and unit figures it snapshots are audited on their own tables.",
    },
    buildings: {
      tier: "b",
      why: "property inventory. §14 rule 6 names the money and round 5 added identity; an address or a name is neither, and the counters on it are trigger-maintained and off every write grant.",
    },
    units: { tier: "b", why: "as buildings: inventory, with the counters trigger-maintained." },
    utility_bills: {
      tier: "b",
      why: "pass-through bills from the utility, recorded rather than negotiated: the amount is the utility's, not a figure the office sets.",
    },
    maintenance_requests: {
      tier: "b",
      why: "workflow. The half of it that is sensitive — vendor, cost, who is billed, the internal note — is withheld from the tenant's read grant entirely (R5-3) rather than watched after the fact.",
    },
    documents: {
      tier: "c",
      why: "RESIDUAL. A document's visibility flags decide who a shared file reaches, and a change to one is not recorded. The compensating control is public.guard_document_visibility(), which FREEZES entity_type, entity_id, file_url and file_name once a row is shared — so a shared document cannot be repointed at another tenancy, which is the change worth witnessing. Checked below.",
    },
    developers: {
      tier: "c",
      why: "RESIDUAL. The developers an office sells alongside (0062): a name, a contact and whether they may see asking prices. The compensating control is that every developer-facing read and write goes through the definer doors (public.developer_grid(), public.developer_set_availability() and their two siblings), each of which checks the building against app.developer_building_ids() on every call, so a change here can only narrow or widen what the office itself chose to share; removal is a soft delete whose deleted_by public.stamp_deleted_by() records.",
    },
    developer_buildings: {
      tier: "c",
      why: "RESIDUAL. Which projects a developer shares (0062), a manager's decision to add or remove. The compensating control is that the developer's reach through it is availability only — unit number, floor, type, size and status, never a tenant, a buyer or money unless show_prices is on — and every move made through it lands in the unit_availability_log trail with the developer named.",
    },
    developer_members: {
      tier: "c",
      why: "RESIDUAL. A developer's logins (0062). The compensating control is the one writer: public.accept_invitation(), which binds redemption to the invited address and requires a live, unexpired invitation that a property manager minted through public.create_invitation() — and invitations IS audited, so every login traces to the audited row that created it. portal_user_id is on no client write list.",
    },
    buyer_activities: {
      tier: "a",
      why: "it IS the trail of what the office did with a customer (0060): calls, viewings, properties shown, enquiries, outcomes, one line each. Insert-only for a client — no update or delete grant and no such policy — with created_by stamped from the session by public.stamp_actor_column(); a correction is a new line, never an edit.",
    },
    buyers: {
      tier: "c",
      why: "RESIDUAL. A customer's contact details and wants (0060). They move no money and no portal reaches them. The compensating control is that a customer is never hard-deleted — there is no delete grant; removal is a soft delete whose deleted_by public.stamp_deleted_by() records from the session — and every change to what they want is followed by the append-only buyer_activities trail of what the office did with them.",
    },
    unit_availability_log: {
      tier: "a",
      why: "it IS the trail of the availability grid (0059): one row per move, written only by app.record_availability() inside the definer doors, with no client insert, update or delete grant and no write policy — a move that could be rewritten would not be the record the office and the developer settle an argument with.",
    },
    sale_commissions: {
      tier: "c",
      why: "RESIDUAL. A commission share is money owed to an agent (0059). The compensating control is that no client grant reaches any column: amounts are written once, by public.complete_unit_sale() from the sold price and the listing's commission terms, and the only later change — pending to collected and back — runs through public.set_commission_status(), manager-only and limited to the caller's own office.",
    },
    unit_photos: {
      tier: "c",
      why: "RESIDUAL. Marketing photos for the public listings site (0059), carrying no personal data and moving no money. The compensating control is the insert policy, which pins every row's path under its own org and unit, and public.stamp_actor_column() on uploaded_by, which records who added each photo from the session and refuses a forged name.",
    },
    unit_owners: {
      tier: "c",
      why: "RESIDUAL, building_owners' twin one level down (0057). A unit holder's share_percent decides how much of that unit's income a landlord is shown, and a holding is hard-deleted when it was mistyped. The compensating control is the same deferred sum-to-100 constraint trigger (unit_owners_shares_sum_100), and the change that matters most — a sale handing a unit to its buyer — runs only through public.complete_unit_sale(), which also stamps the holding with the listing it came from (sale_listing_id, on no client write list). Checked below.",
    },
    building_owners: {
      tier: "c",
      why: "RESIDUAL, and the one on this list most worth closing. A share_percent decides how much of a building's income a landlord is shown, and this is the one table in the schema that HARD-deletes. The compensating control is the deferred sum-to-100 constraint trigger, which makes a share change that does not add up impossible rather than merely visible. Checked below.",
    },
    rent_charges: {
      tier: "c",
      why: "RESIDUAL, and it is money: amount_baisa and amount_paid_baisa are both on the client write lists, deliberately, because recording a partial payment by hand is data entry the office does. The compensating control is downstream: public.sync_contract_balance() recomputes contracts.balance_baisa from this ledger on every insert, update and delete, and contracts DOES carry the trail — so an edit here surfaces as a balance_baisa change in the contracts trail, with the before and the after. What that does not preserve is which charge moved. Checked below.",
    },
    users: {
      tier: "c",
      why: "RESIDUAL. users.email is the password-reset address and users_manager_update lets a colleague's manager change it. The compensating control is that the roster is readable by every member of the office (users_colleague_select), so the change is visible to the person it happened to rather than only to whoever made it. Checked below.",
    },
    payment_allocations: {
      tier: "c",
      why: "RESIDUAL. The split of a payment across charges (0014), written and soft-deleted ONLY by the definer RPCs record_payment, reverse_payment and restore_payment: the client holds no insert, update or delete grant on the table, so there is no client-authored change to it to witness. The compensating control is that every mutation of an allocation happens in the same transaction as a mutation of its parent payment, and payments DOES carry the trail, so a record, a reversal and a restore each leave an audited payments row; the allocation rows are the derived detail of a change already witnessed, and the charge amounts feed the contracts balance trail that carries the money effect.",
    },
    share_links: {
      tier: "c",
      why: "RESIDUAL. A minted link to one owner statement or one receipt (0023, §8.15): the client holds no insert, update or delete grant on the table — only a column SELECT that omits token_hash — so there is no client-authored write to witness. A link is created ONLY by public.create_share_link() and retired ONLY by public.revoke_share_link(), both SECURITY DEFINER, and the frequent write it does take is the view counter bumped by public.resolve_share_link() on the public no-login path, which is anonymous telemetry rather than an office action and would bury the trail if recorded. The compensating control is that a share link creates no financial effect of its own: it points at a document — a payment, or an owner's period figures — that lives on payments, contracts and expenses, and THOSE carry the audit trail, so what the office actually did is witnessed where it happened. The one mutation worth an eye, revocation, is terminal and visible to the office through share_links_office_select.",
    },
    nps_responses: {
      tier: "b",
      why: "the user's own day-90 referral answer to Lucent-the-platform (0025, §8.17): own-row on both sides — nps_self_select is user_id = auth.uid(), and the only writer is that same user through nps_self_insert/update. It carries no money and no PII, only a 0–10 score, an optional would-reference flag or free-text note the user authored about themselves, and three timestamps. There is no office action to witness — a colleague, a manager and another office all see nothing — and the future platform-admin surface (step 13) reads it under service_role. A permanent second copy would add exposure to a private opinion rather than protect anything.",
    },
    saved_views: {
      tier: "b",
      why: "the user's own workspace scope and saved views (0034): own-row on both sides — saved_views_self_select/insert/update/delete are all user_id = auth.uid() on the property ladder — so a colleague, a manager and another office all see nothing. It decides only what the caller's OWN header narrows to; every figure it can lead to is still read under the caller's session and the base tables' policies, it carries no money and no PII (a scope kind, two in-org entity references, a jsonb reserved for filter presets), and there is no office action here to witness. A permanent copy would record a person's private navigation habits rather than protect anything.",
    },
    payment_submissions: {
      tier: "c",
      why: "RESIDUAL. A tenant-submitted bank transfer awaiting office confirmation (0020, §8.5): the tenant INSERTs one pending row through payment_submissions_tenant_insert and holds no update or delete grant on the table, so the only client-authored change is the insert, and every field it may set is pinned to its just-submitted value in that policy. The submission is inert data that never touches the ledger while pending. The compensating control is that its ONE state transition worth witnessing — confirmation — happens in public.confirm_payment_submission(), which applies the money through public.record_payment() in the same transaction, and payments DOES carry the trail: a confirmed transfer therefore leaves an audited payments row and, through sync_contract_balance, an audited contracts.balance_baisa change, while a rejection moves nothing on any money table. The pending row itself carries no figure the office has acted on.",
    },
    unit_sale_listings: {
      tier: "c",
      why: "RESIDUAL. A unit put up for sale (0044, Phase 1): the office creates a listing through unit_sale_listings_staff_insert, and every field the sale RPCs own — the sold_* columns, the buyer, the sale number — is off the client write grant, so the only client-authored change is the create and an edit to the asking price or agent details. A listing carries no rent-ledger effect: it never touches contracts, rent charges or payments. The compensating control is that its one act with a money consequence, marking the unit sold, runs through public.complete_unit_sale(), which sets the units sold markers under definer rights with no client write path and without cascading unit_status, and the sale figures it books create no charge, receipt or balance. The audit trigger is a deliberate Phase-2 follow-up.",
    },
    unit_sale_offers: {
      tier: "c",
      why: "RESIDUAL. Offers logged against a sale listing (0044, Phase 1): staff record an offer through unit_sale_offers_staff_insert and its accepted-or-rejected status is fanned out only by public.accept_sale_offer(), never by a client update, so the client-authored surface is the logged offer and a manager's later edit of its amount or contact. An offer moves no money and touches no ledger table. The compensating control is that acceptance runs through public.accept_sale_offer() in one transaction, and the sale it leads to is finished through public.complete_unit_sale() whose only unit-level effect is the sold markers on units; nothing here writes contracts, rent charges or payments. Audit follows in a Phase-2 pass.",
    },
    unit_sale_installments: {
      tier: "c",
      why: "RESIDUAL. The instalment plan of a financed sale (0044, Phase 1): like payment_allocations it is RPC-managed money — the client holds no insert, update or delete grant on the table, so there is no client-authored change to witness. The plan is written atomically by public.generate_sale_installments() and payments are applied by public.record_sale_installment_payment(), both SECURITY DEFINER under the caller's own can_write_product guard. The compensating control is that every mutation happens through those two RPCs in one transaction, and the schedule creates no rent-ledger effect of its own — it never touches contracts, rent charges or payments, and the sale's unit-level effect is the sold markers set on units by public.complete_unit_sale(). Audit follows in a Phase-2 pass.",
    },
  }

  type Table = { relname: string; audited: boolean }

  const customerTables = () =>
    query<Table>(
      `with carriers as (
         select c.oid
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid
                              and a.attname = 'org_id'
                              and not a.attisdropped
          where n.nspname = 'public' and c.relkind in ('r', 'p')
       ),
       pointed_at as (
         -- Whatever those org_id columns reference: public.organizations, found
         -- rather than named, so a rename or a second tenancy root is covered.
         select distinct con.confrelid as oid
           from pg_constraint con
           join pg_attribute a on a.attrelid = con.conrelid
                              and a.attnum = any (con.conkey)
          where con.contype = 'f'
            and a.attname = 'org_id'
            and con.conrelid in (select oid from carriers)
       )
       select c.relname,
              exists (
                select 1 from pg_trigger tg
                  join pg_proc p on p.oid = tg.tgfoid
                 where tg.tgrelid = c.oid
                   and not tg.tgisinternal
                   and p.proname = 'record_audit_row'
              ) as audited
         from pg_class c
        where c.oid in (select oid from carriers union select oid from pointed_at)
        order by 1`
    )

  it("finds the customer tables and finds real triggers on some of them", async () => {
    const tables = await customerTables()
    expect(tables.length).toBeGreaterThan(20)
    expect(tables.filter((t) => t.audited).length).toBeGreaterThan(5)
  })

  it("puts a trigger on every one of them, or names it with a reason", async () => {
    const tables = await customerTables()
    const unwatched = tables
      .filter((t) => !t.audited)
      .map((t) => t.relname)
      .filter((name) => AUDIT_EXEMPT[name] === undefined)
    expect(
      unwatched,
      "this table carries an org_id and no audit trigger. §14 rule 6 exists so an office can prove what happened: add it to the trigger list in 0006, or add it to AUDIT_EXEMPT with the reason and the compensating control."
    ).toEqual([])
  })

  it("carries no stale exemption", async () => {
    const tables = await customerTables()
    const byName = new Map(tables.map((t) => [t.relname, t]))
    const stale = Object.keys(AUDIT_EXEMPT).filter((name) => {
      const table = byName.get(name)
      // Gone entirely, or it has since been given a trigger and the exemption
      // now reads as a decision that was never revisited.
      return table === undefined || table.audited
    })
    expect(
      stale,
      "AUDIT_EXEMPT names a table that no longer exists, or one that now HAS a trigger: remove the entry so the list keeps meaning what it says"
    ).toEqual([])
  })

  it("states a compensating control for every residual, and each control is real", async () => {
    // Tier (c) is where an exception list stops being documentation and starts
    // being a promise, so each promise is read back out of the catalogue.
    const residuals = Object.entries(AUDIT_EXEMPT).filter(([, e]) => e.tier === "c")
    expect(residuals.length, "no residuals at all, which is a list written to pass").toBeGreaterThan(2)
    for (const [table, entry] of residuals) {
      expect(entry.why, `${table}'s residual does not say RESIDUAL`).toMatch(/RESIDUAL/)
      expect(entry.why, `${table}'s residual names no compensating control`).toMatch(
        /compensating control/i
      )
    }

    // documents: the visibility guard freezes the pointer once a row is shared.
    const [documents] = await query<{ n: number }>(
      `select count(*)::int as n from pg_trigger tg
         join pg_proc p on p.oid = tg.tgfoid
        where tg.tgrelid = 'public.documents'::regclass
          and not tg.tgisinternal
          and p.proname = 'guard_document_visibility'`
    )
    expect(Number(documents.n), "documents lost the guard its residual rests on").toBeGreaterThan(0)

    // building_owners: the deferred sum-to-100 constraint trigger.
    const [shares] = await query<{ n: number }>(
      `select count(*)::int as n from pg_trigger tg
         join pg_proc p on p.oid = tg.tgfoid
        where tg.tgrelid = 'public.building_owners'::regclass
          and not tg.tgisinternal
          and p.proname = 'check_building_owner_shares'`
    )
    expect(Number(shares.n), "building_owners lost the share constraint its residual rests on").toBeGreaterThan(0)

    // unit_owners: the same constraint trigger, one level down (0057).
    const [unitShares] = await query<{ n: number }>(
      `select count(*)::int as n from pg_trigger tg
         join pg_proc p on p.oid = tg.tgfoid
        where tg.tgrelid = 'public.unit_owners'::regclass
          and not tg.tgisinternal
          and p.proname = 'check_unit_owner_shares'`
    )
    expect(Number(unitShares.n), "unit_owners lost the share constraint its residual rests on").toBeGreaterThan(0)

    // rent_charges: the ledger is not watched, but the figure it feeds is. Both
    // halves are checked, because the residual is only true while both hold —
    // the trigger that propagates the change, and the trail on the table it
    // propagates INTO.
    const [propagates] = await query<{ n: number }>(
      `select count(*)::int as n from pg_trigger tg
         join pg_proc p on p.oid = tg.tgfoid
        where tg.tgrelid = 'public.rent_charges'::regclass
          and not tg.tgisinternal
          and p.proname = 'sync_contract_balance'`
    )
    expect(
      Number(propagates.n),
      "rent_charges no longer propagates into contracts.balance_baisa, and its residual rested on that"
    ).toBeGreaterThan(0)
    const [contracts] = await query<{ n: number }>(
      `select count(*)::int as n from pg_trigger tg
         join pg_proc p on p.oid = tg.tgfoid
        where tg.tgrelid = 'public.contracts'::regclass
          and not tg.tgisinternal and p.proname = 'record_audit_row'`
    )
    expect(
      Number(contracts.n),
      "contracts lost the trail rent_charges' residual leans on"
    ).toBeGreaterThan(0)
    // …and balance_baisa is not something a client can simply set, or the
    // propagation is not evidence of anything.
    const [balance] = await query<{ granted: number }>(
      `select count(*)::int as granted from information_schema.column_privileges
        where table_schema = 'public' and table_name = 'contracts'
          and column_name = 'balance_baisa'
          and grantee in ('anon', 'authenticated')
          and privilege_type in ('INSERT', 'UPDATE')`
    )
    expect(Number(balance.granted), "contracts.balance_baisa became client-writable").toBe(0)

    // users and user_product_roles: readable by the office, and the attribution
    // column is stamped from the session rather than chosen.
    for (const table of ["users", "user_product_roles"]) {
      const [readable] = await query<{ n: number }>(
        `select count(*)::int as n from pg_policy p
           where p.polrelid = ('public.' || $1)::regclass and p.polcmd in ('r', '*')`,
        [table]
      )
      expect(Number(readable.n), `${table} lost the readability its residual rests on`).toBeGreaterThan(0)
    }
    const [stamped] = await query<{ n: number }>(
      `select count(*)::int as n from pg_trigger tg
        where tg.tgrelid = 'public.user_product_roles'::regclass
          and not tg.tgisinternal
          and pg_get_triggerdef(tg.oid) ilike '%stamp_actor_column(''granted_by'')%'`
    )
    expect(
      Number(stamped.n),
      "user_product_roles.granted_by is no longer stamped from the session, and its residual rested on that"
    ).toBeGreaterThan(0)
  })

  it("holds every tier (a) entry to the immutability it claims", async () => {
    /**
     * Tier (a) says "it IS the trail, or it is already immutable evidence", and
     * all three entries make the same checkable claim in three sets of words:
     * NOTHING REWRITES THESE ROWS. Only tier (c) was ever checked, so the two
     * tiers doing the most work in this list were the two nobody read back.
     *
     * A row that can be rewritten is not evidence (§14 rule 6), and a table with
     * an update policy is a table whose exemption from the trail has quietly
     * stopped being safe.
     */
    const tierA = Object.entries(AUDIT_EXEMPT).filter(([, e]) => e.tier === "a")
    expect(tierA.length, "tier (a) is empty, so this rule checks nothing").toBeGreaterThan(2)

    const writable: string[] = []
    for (const [table] of tierA) {
      const policies = await query<{ polname: string; polcmd: string }>(
        `select p.polname, p.polcmd from pg_policy p
           where p.polrelid = ('public.' || $1)::regclass
             and p.polcmd in ('w', 'd', '*')`,
        [table]
      )
      for (const policy of policies) {
        writable.push(`${table}.${policy.polname} (${policy.polcmd})`)
      }
    }
    expect(
      writable,
      "a table exempted from the audit trail because it is already immutable evidence has grown an update or delete policy"
    ).toEqual([])
  })

  it("names, in every entry, a control that actually exists", async () => {
    /**
     * The generic half, applied to all eighteen entries at once. Most of these
     * reasons hang on a NAMED object — public.guard_org_numbering(),
     * public.guard_document_visibility(), notifications_self_select,
     * users_colleague_select. A rename leaves the sentence describing something
     * that is no longer there, and the entry keeps reading as "this was
     * considered".
     */
    const functions = await query<{ schema: string; proname: string }>(
      `select n.nspname as schema, p.proname from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('app', 'public')`
    ).then((rows) => new Set(rows.map((r) => `${r.schema}.${r.proname}`)))

    const policiesOn = new Map<string, Set<string>>()
    for (const row of await query<{ relname: string; polname: string }>(
      `select c.relname, p.polname from pg_policy p
         join pg_class c on c.oid = p.polrelid
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'`
    )) {
      if (!policiesOn.has(row.relname)) policiesOn.set(row.relname, new Set())
      policiesOn.get(row.relname)!.add(row.polname)
    }

    const dangling: string[] = []
    let named = 0
    for (const [table, entry] of Object.entries(AUDIT_EXEMPT)) {
      for (const m of entry.why.matchAll(/\b((?:app|public)\.[a-z_]+)\s*\(/g)) {
        named += 1
        if (!functions.has(m[1])) dangling.push(`${table} names ${m[1]}(), which is gone`)
      }
      for (const m of entry.why.matchAll(/\b([a-z_]+_(?:select|insert|update|delete))\b/g)) {
        named += 1
        if (!policiesOn.get(table)?.has(m[1])) {
          dangling.push(`${table} names the policy ${m[1]}, which is not live on it`)
        }
      }
    }
    expect(named, "no exemption names a control at all, so this rule checks nothing").toBeGreaterThan(6)
    expect(
      dangling,
      "an audit exemption rests on a control that no longer exists under that name"
    ).toEqual([])
  })

  it("keeps the platform-written tables platform-written", async () => {
    // The specific claim under tier (b)'s widest entry: org_products says "Only
    // org_products_platform_* may write it — an office cannot lift its own
    // read_only lock". It is the one entry that states a policy-name pattern,
    // and it is the one whose failure would let an office turn its own
    // subscription back on.
    const writers = await query<{ polname: string }>(
      `select p.polname from pg_policy p
        where p.polrelid = 'public.org_products'::regclass
          and p.polcmd in ('a', 'w', 'd', '*')
        order by 1`
    )
    expect(writers.length).toBeGreaterThan(0)
    expect(
      writers.map((w) => w.polname).filter((name) => !name.startsWith("org_products_platform_")),
      "org_products is exempt from the trail because only Lucent writes it, and something else now can"
    ).toEqual([])
  })

  it("redacts the token out of every audit copy of an invitation", async () => {
    // The cost of putting invitations under the trail, asserted at the source
    // rather than only at the data: an audit row is a verbatim copy, and
    // token_hash IS the invitation.
    const [row] = await query<{ prosrc: string }>(
      `select p.prosrc from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app' and p.proname = 'record_audit_row'`
    )
    expect(row, "app.record_audit_row() is gone").toBeDefined()
    expect(row.prosrc, "the audit trigger no longer redacts token_hash").toMatch(
      /token_hash.*\[redacted\]/s
    )
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// F. Every rule above, in BOTH of our schemas (R6-5)
// ═══════════════════════════════════════════════════════════════════════════

describe("the schema this file forgot", () => {
  /**
   * The blind-spot-in-the-predicate shape, one more time, and this time it was
   * this file's own predicate.
   *
   * Every rule above reads `n.nspname = 'public'`, and 0006's own
   * assert_security_invariants() read the same. Between them the two layers
   * could not see a relation in schema `app` AT ALL — while line 83 of 0006
   * grants `usage on schema app to authenticated`, which means a client token
   * can reach anything put there by name.
   *
   * Proven before it was fixed: a table app.zz_shadow carrying civil_id and a
   * secret column, with select, insert and update granted to authenticated,
   * passed the migration's assertion and passed all 355 tests. Nothing said a
   * table may not live in `app` — it just happened that none did, and "no defect
   * has been written yet" is not a control.
   *
   * `app` is where the authorisation helpers live and the one schema every
   * policy in 0006 trusts, which makes it the worst place in the database for an
   * unpoliced relation to appear. The invariant is the simple one: authenticated
   * needs USAGE to call the helpers and needs nothing else, so no client role
   * holds any privilege on any relation there, at any relkind.
   */
  const CLIENT_PRIVILEGES = ["select", "insert", "update", "references"] as const

  /**
   * has_table_privilege() AND has_any_column_privilege(), and the second is not
   * belt and braces — it is the whole finding below.
   *
   * has_table_privilege() answers for the TABLE-level privilege ONLY and returns
   * FALSE when the privilege is held column by column. This file argues that
   * exact distinction three hundred lines above, where it is the thing being
   * asserted; 0006's assert_security_invariants() uses has_table_privilege()
   * alone for its `app` check, so a COLUMN-LEVEL grant on a relation in `app`
   * passes it. See the residual test below, which proves it.
   *
   * delete and trigger have no column-level form and are covered by the table
   * test inside has_any_column_privilege()'s absence; select/insert/update/
   * references are the four that can be held per column.
   */
  const reachableInApp = () =>
    query<{ relname: string; relkind: string; role: string; priv: string }>(
      `select c.relname, c.relkind, g.role, p.priv
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         cross join lateral unnest(array['anon', 'authenticated']) as g(role)
         cross join lateral unnest($1::text[] || array['delete', 'trigger']) as p(priv)
        where n.nspname = 'app'
          and c.relkind in ('r', 'p', 'm', 'v', 'f')
          and (
            has_table_privilege(g.role, c.oid, p.priv)
            or (p.priv = any ($1::text[])
                and has_any_column_privilege(g.role, c.oid, p.priv))
          )
        order by 1, 3, 4`,
      [[...CLIENT_PRIVILEGES]]
    )

  it("hands a client role no privilege on any relation in app, at any relkind", async () => {
    const rows = await reachableInApp()
    expect(
      rows.map((r) => `app.${r.relname} [${r.relkind}]: ${r.priv} to ${r.role}`),
      "app holds the authorisation helpers every policy in 0006 trusts; it holds no data a client reads. Put the relation in public, where the rest of this file can see it."
    ).toEqual([])
  })

  it("would have caught the table, and 0006 would have refused to migrate", async () => {
    // The control, because the rule above is currently true of an empty set and
    // "no violations" over nothing is not a result.
    try {
      await db.exec(`
        create table app.zz_shadow (
          id       uuid primary key default gen_random_uuid(),
          org_id   uuid not null,
          civil_id text
        );
        alter table app.zz_shadow enable row level security;
        alter table app.zz_shadow force row level security;
        create policy zz_shadow_select on app.zz_shadow
          for select to authenticated using (org_id = app.current_org_id());
        grant select on app.zz_shadow to authenticated;
      `)

      const rows = await reachableInApp()
      expect(rows.map((r) => r.relname)).toContain("zz_shadow")

      let raised: string | null = null
      try {
        await db.query("select public.assert_security_invariants()")
      } catch (error) {
        raised = (error as Error).message
      }
      expect(
        raised,
        "0006's own assertion still cannot see a relation in app, so the migration would ship one"
      ).toMatch(/schema app/i)
    } finally {
      await db.exec("drop table if exists app.zz_shadow")
    }

    expect((await reachableInApp()).map((r) => r.relname)).toEqual([])
    await db.query("select public.assert_security_invariants()")
  })

  it("catches the COLUMN-granted one too, in this file and in 0006's own assertion", async () => {
    /**
     * has_table_privilege() answers for the TABLE-level privilege only and is
     * FALSE when the privilege is held column by column, so the first version of
     * the `app` check waved through `grant select (id, org_id, civil_id) on
     * app.zz_shadow to authenticated` — a table in the one schema every policy
     * trusts, readable from a browser token. Worse for a view, which in `app` is
     * security_invoker = false and runs as the role that bypasses row security.
     *
     * 0006 now asks both questions. Unlike the table-wide-grant check, where the
     * distinction is the whole point, here a column grant is exactly as fatal as
     * a table one.
     */
    let raised: string | null = null
    try {
      await db.exec(`
        create table app.zz_shadow_cols (
          id       uuid primary key default gen_random_uuid(),
          org_id   uuid not null,
          civil_id text
        );
        alter table app.zz_shadow_cols enable row level security;
        alter table app.zz_shadow_cols force row level security;
        create policy zz_cols_select on app.zz_shadow_cols
          for select to authenticated using (org_id = app.current_org_id());
        grant select (id, org_id, civil_id) on app.zz_shadow_cols to authenticated;
      `)

      const rows = await reachableInApp()
      expect(
        rows.map((r) => r.relname),
        "a column-granted relation in app is invisible to this rule as well, which would be the finding unfixed"
      ).toContain("zz_shadow_cols")

      try {
        await db.query("select public.assert_security_invariants()")
      } catch (error) {
        raised = (error as Error).message
      }
    } finally {
      await db.exec("drop table if exists app.zz_shadow_cols")
    }

    expect(
      raised,
      "a column-level grant on a relation in app migrated cleanly. assert_security_invariants() is asking has_table_privilege() alone again, which answers false when the privilege is held column by column."
    ).toMatch(/schema app/)
  })

  it("would have caught a VIEW, which is the relkind all three older checks missed", async () => {
    /**
     * The half worth writing separately. The forced-RLS check, the policy check
     * and the materialised-view check cover relkind 'r', 'p' and 'm'. A view is
     * none of those, cannot carry row security at all, and is
     * `security_invoker = false` by default — so it runs as the role that owns
     * `app`, which assert_security_invariants() requires to bypass row security.
     *
     * `create view app.zz_shadow as select * from public.owners` plus one grant
     * is therefore a complete and silent bypass of every policy in 0006, and it
     * satisfies the three older checks by not being the kind of thing they look
     * at.
     */
    try {
      await db.exec(`
        create view app.zz_shadow_view as
          select o.id, o.org_id, o.civil_id from public.owners o;
        grant select on app.zz_shadow_view to authenticated;
      `)

      const rows = await reachableInApp()
      expect(rows.map((r) => `${r.relname} [${r.relkind}]`)).toContain("zz_shadow_view [v]")

      // It really is a bypass, not a theoretical one: read another office's
      // landlord through it as a member of the first.
      const leaked = await asRole(db, { userId: orgs[0].user }, (tx) =>
        tx.query<{ org_id: string }>("select org_id from app.zz_shadow_view")
      )
      expect(
        new Set(leaked.map((r) => r.org_id)).size,
        "the view did not actually cross the boundary, so this control proves less than it claims"
      ).toBeGreaterThan(1)

      let raised: string | null = null
      try {
        await db.query("select public.assert_security_invariants()")
      } catch (error) {
        raised = (error as Error).message
      }
      expect(
        raised,
        "a view in app is readable by a client and the migration's own assertion passes"
      ).toMatch(/schema app/i)
    } finally {
      await db.exec("drop view if exists app.zz_shadow_view")
    }

    expect((await reachableInApp()).map((r) => r.relname)).toEqual([])
    await db.query("select public.assert_security_invariants()")
  })

  it("applies 0006's other relation rules to app as well, not only to public", async () => {
    // The three checks the migration makes about tables are now written over
    // both schemas. Reading that back out of the source is the only way to tell
    // a rule that covers `app` from one that happens to find nothing there.
    const [fn] = await query<{ prosrc: string }>(
      `select p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'assert_security_invariants'`
    )
    const code = fn.prosrc
      .split("\n")
      .filter((line) => !/^\s*--/.test(line))
      .join("\n")
    const scoped = [...code.matchAll(/n\.nspname\s+(?:=\s*'public'|in \(([^)]*)\))/g)]
    expect(scoped.length, "the assertion no longer scopes anything by schema").toBeGreaterThan(3)
    expect(
      scoped.filter((m) => m[1] === undefined).map((m) => m[0]),
      "a relation rule in 0006 is back to reading only `public`, so a table in app is invisible to it again"
    ).toEqual([])
  })
})
