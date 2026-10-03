import { randomUUID } from "node:crypto"

import type { PGlite } from "@electric-sql/pglite"

import { asRole, createTestDb } from "../migrations"

/**
 * The fixture world every isolation suite runs against.
 *
 * Three organisations, staff at all three role levels in each, landlords with
 * different shares of the same building, tenants in different units, and at
 * least one row in every customer table so a cross-org read that returns
 * nothing is proving isolation rather than proving the table was empty.
 */

type Stmt = readonly [string, unknown[]]

const id = () => randomUUID()

const day = 86_400_000
const dayOffset = (n: number) => new Date(Date.now() + n * day)
const isoDate = (n: number) => dayOffset(n).toISOString().slice(0, 10)
const isoStamp = (n: number) => dayOffset(n).toISOString()

/** bigint columns come back as number, string or BigInt depending on the driver. */
export const n = (value: unknown): number => Number(value)

export type StaffActor = { authId: string; email: string; name: string }
export type PortalActor = { authId: string; entityId: string; email: string; name: string }

export type OrgWorld = {
  id: string
  slug: string
  owner: StaffActor
  manager: StaffActor
  staff: StaffActor
  landlord: PortalActor
  coLandlord: PortalActor | null
  tenant: PortalActor
  buildingId: string
  unitId: string
  contractId: string
  chequeId: string
  rentChargeId: string
  paymentId: string
  paymentSubmissionId: string
  saleListingId: string
  saleOfferId: string
  saleInstallmentId: string
  buyerId: string
  developerId: string
  expenseId: string
  utilityBillId: string
  maintenanceId: string
  documentId: string
  invoiceId: string
  gatewayId: string
  notificationId: string
  invitationId: string
  shareLinkId: string
}

type OrgSpec = {
  prefix: string
  slug: string
  nameEn: string
  nameAr: string
  subscriptionStatus: "trial" | "active" | "past_due" | "read_only" | "cancelled"
  coLandlordSharePercent?: number
}

const staffActor = (prefix: string, kind: string, name: string): StaffActor => ({
  authId: id(),
  email: `${kind}@${prefix}.test`,
  name,
})

const portalActor = (prefix: string, kind: string, name: string): PortalActor => ({
  authId: id(),
  entityId: id(),
  email: `${kind}@${prefix}.test`,
  name,
})

const buildOrg = (spec: OrgSpec) => {
  const p = spec.prefix
  const coShare = spec.coLandlordSharePercent ?? 0

  const org: OrgWorld = {
    id: id(),
    slug: spec.slug,
    owner: staffActor(p, "owner", "Salim Al Hinai"),
    manager: staffActor(p, "manager", "Fatma Al Balushi"),
    staff: staffActor(p, "staff", "Rahul Menon"),
    landlord: portalActor(p, "landlord", "Khalid Al Rawahi"),
    coLandlord: coShare > 0 ? portalActor(p, "colandlord", "Aisha Al Rawahi") : null,
    tenant: portalActor(p, "tenant", "Yusuf Al Amri"),
    buildingId: id(),
    unitId: id(),
    contractId: id(),
    chequeId: id(),
    rentChargeId: id(),
    paymentId: id(),
    paymentSubmissionId: id(),
    saleListingId: id(),
    saleOfferId: id(),
    saleInstallmentId: id(),
    buyerId: id(),
    developerId: id(),
    expenseId: id(),
    utilityBillId: id(),
    maintenanceId: id(),
    documentId: id(),
    invoiceId: id(),
    gatewayId: id(),
    notificationId: id(),
    invitationId: id(),
    shareLinkId: id(),
  }

  const authRows: Stmt[] = [
    org.owner,
    org.manager,
    org.staff,
    org.landlord,
    org.coLandlord,
    org.tenant,
  ]
    .filter((a): a is StaffActor | PortalActor => a !== null)
    .map((a) => [
      "insert into auth.users (id, email) values ($1, $2)",
      [a.authId, a.email],
    ])

  const invoiceLineId = id()

  const statements: Stmt[] = [
    [
      `insert into public.organizations
         (id, name_en, name_ar, slug, cr_number, phone, email, governorate,
          subscription_status, billed_units, unit_rate_baisa)
       values ($1, $2, $3, $4, $5, '+968 2400 0000', $6, 'Muscat', $7, 24, 950)`,
      [org.id, spec.nameEn, spec.nameAr, spec.slug, `CR-${p}-1001`, `office@${p}.test`, spec.subscriptionStatus],
    ],
    [
      "insert into public.org_settings (org_id, receipt_prefix, contract_prefix) values ($1, $2, $3)",
      [org.id, `${p.toUpperCase()}-REC-`, `${p.toUpperCase()}-CON-`],
    ],
    [
      `insert into public.org_products
         (org_id, product, status, billed_quantity, unit_rate_baisa, activated_at)
       values ($1, 'property', 'active', 24, 950, now())`,
      [org.id],
    ],

    [
      "insert into public.users (id, org_id, name, email) values ($1, $2, $3, $4)",
      [org.owner.authId, org.id, org.owner.name, org.owner.email],
    ],
    [
      "insert into public.users (id, org_id, name, email) values ($1, $2, $3, $4)",
      [org.manager.authId, org.id, org.manager.name, org.manager.email],
    ],
    [
      "insert into public.users (id, org_id, name, email) values ($1, $2, $3, $4)",
      [org.staff.authId, org.id, org.staff.name, org.staff.email],
    ],

    [
      "insert into public.user_product_roles (org_id, user_id, product, role) values ($1, $2, 'property', 'owner')",
      [org.id, org.owner.authId],
    ],
    [
      "insert into public.user_product_roles (org_id, user_id, product, role) values ($1, $2, 'property', 'manager')",
      [org.id, org.manager.authId],
    ],
    [
      "insert into public.user_product_roles (org_id, user_id, product, role) values ($1, $2, 'property', 'staff')",
      [org.id, org.staff.authId],
    ],

    // R5-5: an OFFICE invitation now names the product the hire is being brought
    // in for, and app.can_reach_office_invitation() reads that column. Left null
    // this row would be the ORG OWNER'S ALONE — which is the correct meaning of
    // "no product named", and the wrong fixture: every office in this world is a
    // property office hiring property staff, and eight suites read this row as
    // the invitation a property MANAGER issued and may still see.
    [
      `insert into public.invitations (id, org_id, email, role, product, token_hash, expires_at, invited_by)
       values ($1, $2, $3, 'staff', 'property', $4, $5, $6)`,
      [org.invitationId, org.id, `newhire@${p}.test`, `token-hash-${p}`, isoStamp(14), org.owner.authId],
    ],
    [
      `insert into public.audit_log (org_id, user_id, action, entity_type, entity_id, after_json)
       values ($1, $2, 'seed', 'organization', $1, '{"seed": true}'::jsonb)`,
      [org.id, org.owner.authId],
    ],
    [
      `insert into public.notifications (id, org_id, user_id, type, title_en, title_ar)
       values ($1, $2, $3, 'cheque_due', 'Cheque due tomorrow', 'شيك مستحق غدا')`,
      [org.notificationId, org.id, org.owner.authId],
    ],
    [
      `insert into public.notifications (org_id, user_id, type, title_en, title_ar)
       values ($1, $2, 'cheque_due', 'Cheque due tomorrow', 'شيك مستحق غدا')`,
      [org.id, org.manager.authId],
    ],
    [
      `insert into public.notifications (org_id, user_id, type, title_en, title_ar)
       values ($1, $2, 'cheque_due', 'Cheque due tomorrow', 'شيك مستحق غدا')`,
      [org.id, org.staff.authId],
    ],

    // One day-90 referral response per org, addressed to the owner: a promoter
    // (score 9) who agreed to be a reference. Gives every customer table a
    // fixture row so the cross-org isolation loop proves isolation rather than
    // emptiness, and makes the owner ineligible-for-a-year in referral.test.ts.
    [
      `insert into public.nps_responses (org_id, user_id, score, would_reference, answered_at)
       values ($1, $2, 9, true, now())`,
      [org.id, org.owner.authId],
    ],

    [
      `insert into public.subscription_invoices
         (id, org_id, period_start, period_end, subtotal_baisa, total_baisa, status)
       values ($1, $2, $3, $4, 15600, 15600, 'sent')`,
      [org.invoiceId, org.id, isoDate(-30), isoDate(0)],
    ],
    [
      `insert into public.subscription_invoice_lines
         (id, org_id, invoice_id, product, quantity, unit_rate_baisa,
          period_start, period_end, amount_baisa, description)
       values ($1, $2, $3, 'property', 24, 650, $4, $5, 15600, 'Lucent Property')`,
      [invoiceLineId, org.id, org.invoiceId, isoDate(-30), isoDate(0)],
    ],
    [
      "insert into public.unit_count_snapshots (org_id, unit_count, note) values ($1, 24, 'seed')",
      [org.id],
    ],
    // 0064: a unit restored from the archive mid-month, already billed on the
    // seed invoice (so no later invoice in the suite picks it up again).
    [
      `insert into public.subscription_adjustments
         (org_id, kind, units, rate_baisa, amount_baisa, period_from, period_to, invoice_id)
       values ($1, 'restored', 1, 950, 475, $2, $3, $4)`,
      [org.id, isoDate(-15), isoDate(0), org.invoiceId],
    ],

    // The step-6 dashboard precompute (0015). One summary row per org and one
    // point-in-time history row a month back, so the cross-org isolation loop
    // has a fixture in both tables to prove a foreign session cannot read.
    [
      "insert into public.dashboard_org_metrics (org_id, outstanding_baisa, occupied_units, total_units) values ($1, 300000, 1, 1)",
      [org.id],
    ],
    [
      `insert into public.dashboard_metric_daily
         (org_id, metric_date, occupied_units, total_units, outstanding_baisa)
       values ($1, $2, 1, 1, 300000)`,
      [org.id, isoDate(-30)],
    ],

    [
      `insert into public.owners
         (id, org_id, name_en, name_ar, phone, civil_id, management_fee_percent, portal_user_id)
       values ($1, $2, $3, 'خالد الرواحي', '+968 9900 0001', $4, 5, $5)`,
      [org.landlord.entityId, org.id, org.landlord.name, `CI-${p}-L1`, org.landlord.authId],
    ],
    [
      `insert into public.tenants
         (id, org_id, name_en, name_ar, phone, civil_id, passport_number, employer, portal_user_id)
       values ($1, $2, $3, 'يوسف العامري', '+968 9900 0002', $4, $5, 'Oman LNG', $6)`,
      [org.tenant.entityId, org.id, org.tenant.name, `CI-${p}-T1`, `P-${p}-T1`, org.tenant.authId],
    ],
    [
      `insert into public.buildings
         (id, org_id, name_en, name_ar, address_en, area, governorate)
       values ($1, $2, $3, 'برج النور', 'Way 3021, Al Khuwair', 'Al Khuwair', 'Muscat')`,
      [org.buildingId, org.id, `${spec.nameEn} Tower`],
    ],
    [
      `insert into public.building_owners
         (org_id, building_id, owner_id, share_percent, is_primary, started_at)
       values ($1, $2, $3, $4, true, $5)`,
      [org.id, org.buildingId, org.landlord.entityId, 100 - coShare, isoDate(-365)],
    ],
    // One saved workspace view per org (0034), the owner's own: a named
    // building scope. Like nps_responses above, the row is own-row on both
    // sides, so it is addressed to the owner the cross-org loop reads as —
    // a fixture proving isolation rather than emptiness. Seeded after the
    // building it references: the FK is immediate, not deferred.
    [
      `insert into public.saved_views (org_id, user_id, name, scope_type, building_id)
       values ($1, $2, 'Seed building view', 'building', $3)`,
      [org.id, org.owner.authId, org.buildingId],
    ],
    [
      `insert into public.units
         (id, org_id, building_id, unit_number, floor, type, bedrooms, bathrooms,
          area_sqm, status, market_rent_baisa)
       values ($1, $2, $3, '101', 1, 'apartment', 2, 2, 120, 'occupied', 500000)`,
      [org.unitId, org.id, org.buildingId],
    ],
    // 0066: the trail of archives and restores — one past restore of unit 101
    [
      `insert into public.unit_archive_events (org_id, unit_id, action)
       values ($1, $2, 'restored')`,
      [org.id, org.unitId],
    ],
    [
      `insert into public.contracts
         (id, org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
          payment_frequency, deposit_baisa, status)
       values ($1, $2, $3, $4, $5, $6, 500000, 'monthly', 500000, 'active')`,
      [org.contractId, org.id, org.unitId, org.tenant.entityId, isoDate(-180), isoDate(185)],
    ],
    [
      `insert into public.cheques
         (id, org_id, contract_id, cheque_number, bank_name, amount_baisa, due_date, status)
       values ($1, $2, $3, $4, 'Bank Muscat', 500000, $5, 'pending')`,
      [org.chequeId, org.id, org.contractId, `${p}-CHQ-0001`, isoDate(15)],
    ],
    [
      `insert into public.rent_charges
         (id, org_id, contract_id, due_date, period_start, period_end,
          amount_baisa, amount_paid_baisa, status, cheque_id)
       values ($1, $2, $3, $4, $5, $6, 500000, 200000, 'partially_paid', $7)`,
      [org.rentChargeId, org.id, org.contractId, isoDate(-15), isoDate(-30), isoDate(0), org.chequeId],
    ],
    [
      `insert into public.payments
         (id, org_id, contract_id, rent_charge_id, amount_baisa, method, received_at, received_by)
       values ($1, $2, $3, $4, 400000, 'bank_transfer', $5, $6)`,
      [org.paymentId, org.id, org.contractId, org.rentChargeId, isoStamp(-10), org.staff.authId],
    ],
    // The seed payment's allocation to the charge it settled (0014). One row per
    // customer org so the cross-org isolation loop has a fixture to prove against.
    [
      `insert into public.payment_allocations
         (org_id, payment_id, rent_charge_id, amount_baisa)
       values ($1, $2, $3, 400000)`,
      [org.id, org.paymentId, org.rentChargeId],
    ],
    // A pending tenant-submitted bank transfer (0020), awaiting office confirmation.
    // One per org so the cross-org isolation loop has a fixture to prove against.
    [
      `insert into public.payment_submissions
         (id, org_id, contract_id, rent_charge_id, tenant_id, amount_baisa,
          receipt_image_key, payee_kind, status)
       values ($1, $2, $3, $4, $5, 300000, $6, 'org', 'pending')`,
      [
        org.paymentSubmissionId,
        org.id,
        org.contractId,
        org.rentChargeId,
        org.tenant.entityId,
        `${org.id}/${org.tenant.entityId}/seed-receipt.jpg`,
      ],
    ],
    // A unit-sale listing and the offer + instalment hung off it (0044). One set
    // per org so the cross-org isolation loop has a fixture in each sale table to
    // prove against. sale_number is trigger-assigned, so it is omitted here.
    [
      `insert into public.unit_sale_listings
         (id, org_id, unit_id, status, asking_price_baisa, agent_name, commission_percent)
       values ($1, $2, $3, 'for_sale', 25000000, 'Gulf Property Partners', 2.5)`,
      [org.saleListingId, org.id, org.unitId],
    ],
    [
      `insert into public.unit_sale_offers
         (id, org_id, listing_id, offer_amount_baisa, offered_at, buyer_name, status)
       values ($1, $2, $3, 24000000, $4, 'Interested Buyer', 'pending')`,
      [org.saleOfferId, org.id, org.saleListingId, isoDate(-3)],
    ],
    [
      `insert into public.unit_sale_installments
         (id, org_id, listing_id, seq, due_date, amount_baisa, status)
       values ($1, $2, $3, 1, $4, 5000000, 'due')`,
      [org.saleInstallmentId, org.id, org.saleListingId, isoDate(30)],
    ],
    // 0059: one row in each sales table, so the isolation loop has something in
    // each org to prove against — an availability move, a photo, a commission.
    [
      `insert into public.unit_availability_log
         (org_id, unit_id, from_status, to_status, changed_by_kind)
       values ($1, $2, 'available', 'reserved', 'office')`,
      [org.id, org.unitId],
    ],
    [
      `insert into public.unit_photos (org_id, unit_id, path) values ($1, $2, $3)`,
      [org.id, org.unitId, `${org.id}/${org.unitId}/seed-photo.jpg`],
    ],
    [
      `insert into public.sale_commissions
         (org_id, listing_id, agent_user_id, role, share_percent, amount_baisa)
       values ($1, $2, $3, 'both', 100, 625000)`,
      [org.id, org.saleListingId, org.staff.authId],
    ],
    // 0060: a customer and one line of their history.
    [
      `insert into public.buyers (id, org_id, name, phone, budget_max_baisa, agent_user_id)
       values ($1, $2, 'Seed Customer', '+968 9900 0099', 90000000, $3)`,
      [org.buyerId, org.id, org.staff.authId],
    ],
    [
      `insert into public.buyer_activities (org_id, buyer_id, kind, listing_id, body)
       values ($1, $2, 'call', $3, 'Asked about the listing')`,
      [org.id, org.buyerId, org.saleListingId],
    ],
    // 0062: a developer the office sells alongside, sharing the building, with
    // one login (the org's owner identity stands in: any auth user will do for
    // the isolation loop, and no developer door is exercised here).
    [
      `insert into public.developers (id, org_id, name_en) values ($1, $2, 'Seed Developments')`,
      [org.developerId, org.id],
    ],
    [
      `insert into public.developer_buildings (org_id, developer_id, building_id) values ($1, $2, $3)`,
      [org.id, org.developerId, org.buildingId],
    ],
    [
      `insert into public.developer_members (org_id, developer_id, portal_user_id, email, name)
       values ($1, $2, $3, $4, 'Seed developer login')`,
      [org.id, org.developerId, org.landlord.authId, org.landlord.email],
    ],
    [
      `insert into public.expenses
         (id, org_id, building_id, category, amount_baisa, expense_date, vendor)
       values ($1, $2, $3, 'maintenance', 200000, $4, 'Al Sahwa Services')`,
      [org.expenseId, org.id, org.buildingId, isoDate(-20)],
    ],
    [
      `insert into public.utility_bills
         (id, org_id, unit_id, type, period_start, period_end, amount_baisa, due_date, status)
       values ($1, $2, $3, 'electricity', $4, $5, 24000, $6, 'unpaid')`,
      [org.utilityBillId, org.id, org.unitId, isoDate(-40), isoDate(-10), isoDate(5)],
    ],
    [
      `insert into public.maintenance_requests
         (id, org_id, unit_id, tenant_id, title, description, priority, status)
       values ($1, $2, $3, $4, 'Air conditioner leaking', 'Water on the floor', 'urgent', 'open')`,
      [org.maintenanceId, org.id, org.unitId, org.tenant.entityId],
    ],
    [
      `insert into public.documents
         (id, org_id, entity_type, entity_id, file_url, file_name, category,
          visible_to_tenant, uploaded_by)
       values ($1, $2, 'contract', $3, $4, 'tenancy-contract.pdf', 'contract', true, $5)`,
      [org.documentId, org.id, org.contractId, `https://files.test/${p}/contract.pdf`, org.staff.authId],
    ],
    [
      `insert into public.payment_gateway_connections
         (id, org_id, provider, display_name, currency, credentials_fingerprint,
          is_enabled, is_default, created_by)
       values ($1, $2, 'thawani', 'Thawani', 'OMR', $3, true, true, $4)`,
      [org.gatewayId, org.id, `fp-${p}`, org.owner.authId],
    ],
    [
      `insert into public.payment_webhook_events
         (org_id, provider, external_event_id, payload_json, signature_verified, payment_id)
       values ($1, 'thawani', $2, '{"event": "checkout.completed"}'::jsonb, true, $3)`,
      [org.id, `evt-${p}-0001`, org.paymentId],
    ],
    // A minted share link (0023, §8.15) — a statement link for this org's
    // landlord, so the cross-org isolation loop and the audit-exemption census
    // have a share_links fixture to prove against. token_hash is a stand-in for
    // the sha256 create_share_link would store; the raw token exists nowhere.
    [
      `insert into public.share_links
         (id, org_id, kind, token_hash, owner_id, period_from, period_to, expires_at, created_by)
       values ($1, $2, 'statement', $3, $4, $5, $6, $7, $8)`,
      [
        org.shareLinkId,
        org.id,
        `share-token-hash-${p}`,
        org.landlord.entityId,
        isoDate(-30),
        isoDate(0),
        isoStamp(14),
        org.owner.authId,
      ],
    ],
  ]

  if (org.coLandlord) {
    statements.push(
      [
        `insert into public.owners
           (id, org_id, name_en, name_ar, phone, civil_id, portal_user_id)
         values ($1, $2, $3, 'عائشة الرواحي', '+968 9900 0003', $4, $5)`,
        [org.coLandlord.entityId, org.id, org.coLandlord.name, `CI-${p}-L2`, org.coLandlord.authId],
      ],
      // Inserted in the same transaction as the 100 - coShare row above: the
      // sum-to-100 trigger is deferred, and a two-owner building necessarily
      // passes through a moment where the shares do not add up.
      [
        `insert into public.building_owners
           (org_id, building_id, owner_id, share_percent, started_at)
         values ($1, $2, $3, $4, $5)`,
        [org.id, org.buildingId, org.coLandlord.entityId, coShare, isoDate(-365)],
      ]
    )
  }

  return { org, authRows, statements }
}

export type World = {
  db: PGlite
  a: OrgWorld
  b: OrgWorld
  readOnly: OrgWorld
  /** Org A only: a second tenant, in a different unit of the same building. */
  tenantTwo: PortalActor
  contractTwoId: string
  unitTwoId: string
  rentChargeTwoId: string
  paymentTwoId: string
  documentTwoId: string
  documentPrivateId: string
  utilityBillTwoId: string
  utilityBillBeforeTenancyId: string
  maintenanceTwoId: string
  /** Org A only: a building the 25% co-landlord holds no share of. */
  soleBuildingId: string
  soleUnitId: string
  soleExpenseId: string
  documentSoleBuildingId: string
  /** Org A only: a building whose 40% owner sold out six months ago. */
  legacyBuildingId: string
  legacyUnitId: string
  legacyContractId: string
  legacyPaymentId: string
  formerLandlord: PortalActor
  /** Lucent staff: an auth identity with no public.users row anywhere. */
  platformAdmin: StaffActor
}

/**
 * Org A's second product, and the people whose whole authority sits on it.
 *
 * The base world is one product wide, which is why two rounds of auditing never
 * saw a cross-PRODUCT read: with only 'property' live, a role row and an
 * org-wide credential are indistinguishable. Suites that need the second
 * product ask for it, so the other nine do not pay for the extra rows.
 */
export type CrossProductActors = {
  /** ('daycare', 'manager') and nothing else, on a daycare the office bought. */
  daycareManager: StaffActor
  /** ('daycare', 'staff'), the colleague a daycare manager may promote. */
  daycareStaff: StaffActor
  /** ('gym', 'owner') in an office that never bought the gym: not a role at all. */
  ghostOwner: StaffActor
  /** On the payroll, holding no product role anywhere. */
  newcomer: StaffActor
}

export const addSecondProduct = async (world: World): Promise<CrossProductActors> => {
  const actors: CrossProductActors = {
    daycareManager: staffActor("orga", "daycaremgr", "Muna Al Riyami"),
    daycareStaff: staffActor("orga", "daycarestaff", "Zahra Al Kindi"),
    ghostOwner: staffActor("orga", "ghostowner", "Badr Al Maskari"),
    newcomer: staffActor("orga", "newcomer", "Amal Al Harthy"),
  }
  const everyone = Object.values(actors)

  for (const actor of everyone) {
    await world.db.query("insert into auth.users (id, email) values ($1, $2)", [
      actor.authId,
      actor.email,
    ])
  }

  await asRole(world.db, { role: "service_role" }, async (tx) => {
    await tx.query(
      `insert into public.org_products
         (org_id, product, status, billed_quantity, unit_rate_baisa, activated_at)
       values ($1, 'daycare', 'active', 40, 900, now())`,
      [world.a.id]
    )

    for (const actor of everyone) {
      await tx.query(
        "insert into public.users (id, org_id, name, email) values ($1, $2, $3, $4)",
        [actor.authId, world.a.id, actor.name, actor.email]
      )
    }

    await tx.query(
      "insert into public.user_product_roles (org_id, user_id, product, role) values ($1, $2, 'daycare', 'manager')",
      [world.a.id, actors.daycareManager.authId]
    )
    await tx.query(
      "insert into public.user_product_roles (org_id, user_id, product, role) values ($1, $2, 'daycare', 'staff')",
      [world.a.id, actors.daycareStaff.authId]
    )
    // No org_products row for 'gym' exists in any organisation here, so this row
    // is a role on a product the office never bought.
    await tx.query(
      "insert into public.user_product_roles (org_id, user_id, product, role) values ($1, $2, 'gym', 'owner')",
      [world.a.id, actors.ghostOwner.authId]
    )
  })

  return actors
}

/** Money the assertions are written against, so a fixture edit cannot silently move a target. */
export const AMOUNTS = {
  paymentOne: 400_000,
  paymentTwo: 300_000,
  rentChargeOne: 500_000,
  rentChargeOnePaid: 200_000,
  rentChargeTwo: 400_000,
  expenseOne: 200_000,
  legacyPayment: 1_000_000,
  coLandlordSharePercent: 25,
  formerLandlordSharePercent: 40,
} as const

export const CUSTOMER_TABLES = [
  "org_settings",
  "subscription_invoices",
  "subscription_invoice_lines",
  "subscription_adjustments",
  "unit_count_snapshots",
  "unit_archive_events",
  "users",
  "user_product_roles",
  "org_products",
  "invitations",
  "audit_log",
  "notifications",
  "owners",
  "tenants",
  "buildings",
  "building_owners",
  "units",
  "contracts",
  "cheques",
  "rent_charges",
  "payments",
  "payment_allocations",
  "payment_submissions",
  "unit_sale_listings",
  "unit_sale_offers",
  "unit_owners",
  "unit_availability_log",
  "unit_photos",
  "sale_commissions",
  "buyers",
  "buyer_activities",
  "developers",
  "developer_buildings",
  "developer_members",
  "unit_sale_installments",
  "expenses",
  "utility_bills",
  "maintenance_requests",
  "documents",
  "payment_gateway_connections",
  "payment_webhook_events",
  "dashboard_org_metrics",
  "dashboard_metric_daily",
  "share_links",
  "nps_responses",
  "saved_views",
] as const

export const OWNER_PORTAL_VIEWS = [
  "owner_portal_buildings",
  "owner_portal_units",
  "owner_portal_income",
  "owner_portal_rent_charges",
  "owner_portal_expenses",
  "owner_portal_monthly",
] as const

export const createWorld = async (): Promise<World> => {
  const db = await createTestDb()

  const a = buildOrg({
    prefix: "orga",
    slug: "alpha-estates",
    nameEn: "Alpha Estates",
    nameAr: "ألفا العقارية",
    subscriptionStatus: "active",
    coLandlordSharePercent: AMOUNTS.coLandlordSharePercent,
  })
  const b = buildOrg({
    prefix: "orgb",
    slug: "beta-estates",
    nameEn: "Beta Estates",
    nameAr: "بيتا العقارية",
    subscriptionStatus: "active",
  })
  const readOnly = buildOrg({
    prefix: "orgr",
    slug: "gamma-estates",
    nameEn: "Gamma Estates",
    nameAr: "غاما العقارية",
    subscriptionStatus: "read_only",
  })

  const tenantTwo = portalActor("orga", "tenant2", "Noura Al Saadi")
  const formerLandlord = portalActor("orga", "exlandlord", "Said Al Habsi")
  const platformAdmin = staffActor("lucent", "admin", "Lucent Support")

  const extras = {
    unitTwoId: id(),
    contractTwoId: id(),
    chequeTwoId: id(),
    rentChargeTwoId: id(),
    paymentTwoId: id(),
    documentTwoId: id(),
    documentPrivateId: id(),
    documentSoleBuildingId: id(),
    utilityBillTwoId: id(),
    utilityBillBeforeTenancyId: id(),
    maintenanceTwoId: id(),
    soleBuildingId: id(),
    soleUnitId: id(),
    soleExpenseId: id(),
    legacyBuildingId: id(),
    legacyUnitId: id(),
    legacyContractId: id(),
    legacyPaymentId: id(),
    legacyTenantId: id(),
  }

  const orgA = a.org
  const extraAuth: Stmt[] = [tenantTwo, formerLandlord, platformAdmin].map((actor) => [
    "insert into auth.users (id, email) values ($1, $2)",
    [actor.authId, actor.email],
  ])

  const extraStatements: Stmt[] = [
    // Lucent's platform admin, registered in the roster table 0026 makes the
    // source of truth for app.is_platform_admin(). Every suite that acts as this
    // identity (cross-org, audit-trail, commercial-surface, round-four, …) drives
    // it by userId, so seeding the row here is what keeps them green after the
    // helper stopped reading the JWT claim.
    [
      "insert into public.platform_admins (user_id) values ($1)",
      [platformAdmin.authId],
    ],
    [
      `insert into public.tenants
         (id, org_id, name_en, name_ar, phone, civil_id, passport_number, portal_user_id)
       values ($1, $2, $3, 'نورة السعدي', '+968 9900 0004', 'CI-orga-T2', 'P-orga-T2', $4)`,
      [tenantTwo.entityId, orgA.id, tenantTwo.name, tenantTwo.authId],
    ],
    [
      `insert into public.units
         (id, org_id, building_id, unit_number, floor, type, bedrooms, bathrooms,
          area_sqm, status, market_rent_baisa)
       values ($1, $2, $3, '102', 1, 'apartment', 3, 2, 140, 'occupied', 400000)`,
      [extras.unitTwoId, orgA.id, orgA.buildingId],
    ],
    [
      `insert into public.contracts
         (id, org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
          payment_frequency, deposit_baisa, status)
       values ($1, $2, $3, $4, $5, $6, 400000, 'monthly', 400000, 'active')`,
      [extras.contractTwoId, orgA.id, extras.unitTwoId, tenantTwo.entityId, isoDate(-120), isoDate(245)],
    ],
    [
      `insert into public.cheques
         (id, org_id, contract_id, cheque_number, bank_name, amount_baisa, due_date, status)
       values ($1, $2, $3, 'orga-CHQ-0002', 'NBO', 400000, $4, 'pending')`,
      [extras.chequeTwoId, orgA.id, extras.contractTwoId, isoDate(20)],
    ],
    [
      `insert into public.rent_charges
         (id, org_id, contract_id, due_date, period_start, period_end,
          amount_baisa, amount_paid_baisa, status, cheque_id)
       values ($1, $2, $3, $4, $5, $6, 400000, 0, 'overdue', $7)`,
      [
        extras.rentChargeTwoId,
        orgA.id,
        extras.contractTwoId,
        isoDate(-12),
        isoDate(-30),
        isoDate(0),
        extras.chequeTwoId,
      ],
    ],
    [
      `insert into public.payments
         (id, org_id, contract_id, amount_baisa, method, received_at, received_by)
       values ($1, $2, $3, 300000, 'cash', $4, $5)`,
      [extras.paymentTwoId, orgA.id, extras.contractTwoId, isoStamp(-5), orgA.staff.authId],
    ],
    [
      `insert into public.utility_bills
         (id, org_id, unit_id, type, period_start, period_end, amount_baisa, status)
       values ($1, $2, $3, 'water', $4, $5, 12000, 'unpaid')`,
      [extras.utilityBillTwoId, orgA.id, extras.unitTwoId, isoDate(-40), isoDate(-10)],
    ],
    // Billed to the unit before this tenant moved in, so it belongs to whoever
    // rented it before them (§10: no visibility of any other tenant's data).
    [
      `insert into public.utility_bills
         (id, org_id, unit_id, type, period_start, period_end, amount_baisa, status)
       values ($1, $2, $3, 'water', $4, $5, 9000, 'paid')`,
      [extras.utilityBillBeforeTenancyId, orgA.id, extras.unitTwoId, isoDate(-300), isoDate(-270)],
    ],
    [
      `insert into public.maintenance_requests
         (id, org_id, unit_id, tenant_id, title, priority, status)
       values ($1, $2, $3, $4, 'Kitchen tap dripping', 'normal', 'open')`,
      [extras.maintenanceTwoId, orgA.id, extras.unitTwoId, tenantTwo.entityId],
    ],
    [
      `insert into public.documents
         (id, org_id, entity_type, entity_id, file_url, file_name, category,
          visible_to_tenant, uploaded_by)
       values ($1, $2, 'contract', $3, 'https://files.test/orga/contract-2.pdf',
               'tenancy-contract-2.pdf', 'contract', true, $4)`,
      [extras.documentTwoId, orgA.id, extras.contractTwoId, orgA.staff.authId],
    ],
    // Same contract as the tenant's own, flag off: sharing is opt-in per document.
    [
      `insert into public.documents
         (id, org_id, entity_type, entity_id, file_url, file_name, category,
          visible_to_tenant, uploaded_by)
       values ($1, $2, 'contract', $3, 'https://files.test/orga/internal-note.pdf',
               'internal-note.pdf', 'other', false, $4)`,
      [extras.documentPrivateId, orgA.id, orgA.contractId, orgA.staff.authId],
    ],

    [
      `insert into public.buildings
         (id, org_id, name_en, name_ar, address_en, area, governorate)
       values ($1, $2, 'Ruwi Heights', 'مرتفعات روي', 'Way 1100, Ruwi', 'Ruwi', 'Muscat')`,
      [extras.soleBuildingId, orgA.id],
    ],
    [
      `insert into public.building_owners
         (org_id, building_id, owner_id, share_percent, is_primary, started_at)
       values ($1, $2, $3, 100, true, $4)`,
      [orgA.id, extras.soleBuildingId, orgA.landlord.entityId, isoDate(-365)],
    ],
    [
      `insert into public.units
         (id, org_id, building_id, unit_number, floor, type, status, market_rent_baisa, vacant_since)
       values ($1, $2, $3, '201', 2, 'shop', 'vacant', 700000, $4)`,
      [extras.soleUnitId, orgA.id, extras.soleBuildingId, isoDate(-45)],
    ],
    // 0057: a unit held in an owner's own name, so unit_owners has an org A row
    // for the isolation loop to prove against. The landlord already owns Ruwi
    // Heights whole, so holding its shop outright moves no figure anywhere.
    [
      `insert into public.unit_owners (org_id, unit_id, owner_id, share_percent, started_at)
       values ($1, $2, $3, 100, $4)`,
      [orgA.id, extras.soleUnitId, orgA.landlord.entityId, isoDate(-365)],
    ],
    [
      `insert into public.expenses
         (id, org_id, building_id, category, amount_baisa, expense_date, vendor)
       values ($1, $2, $3, 'cleaning', 100000, $4, 'Muscat Clean')`,
      [extras.soleExpenseId, orgA.id, extras.soleBuildingId, isoDate(-18)],
    ],
    [
      `insert into public.documents
         (id, org_id, entity_type, entity_id, file_url, file_name, category,
          visible_to_owner, uploaded_by)
       values ($1, $2, 'building', $3, 'https://files.test/orga/title-deed.pdf',
               'title-deed.pdf', 'other', true, $4)`,
      [extras.documentSoleBuildingId, orgA.id, extras.soleBuildingId, orgA.staff.authId],
    ],

    [
      `insert into public.buildings
         (id, org_id, name_en, name_ar, address_en, area, governorate)
       values ($1, $2, 'Seeb Residences', 'مساكن السيب', 'Way 4402, Seeb', 'Seeb', 'Muscat')`,
      [extras.legacyBuildingId, orgA.id],
    ],
    // The transfer, recorded rather than overwritten (§9): a 60/40 split that
    // ended six months ago, and a 100% holding since.
    [
      `insert into public.building_owners
         (org_id, building_id, owner_id, share_percent, started_at, ended_at)
       values ($1, $2, $3, 60, $4, $5)`,
      [orgA.id, extras.legacyBuildingId, orgA.landlord.entityId, isoDate(-730), isoDate(-180)],
    ],
    [
      `insert into public.owners
         (id, org_id, name_en, name_ar, phone, civil_id, portal_user_id)
       values ($1, $2, $3, 'سعيد الحبسي', '+968 9900 0005', 'CI-orga-L3', $4)`,
      [formerLandlord.entityId, orgA.id, formerLandlord.name, formerLandlord.authId],
    ],
    [
      `insert into public.building_owners
         (org_id, building_id, owner_id, share_percent, started_at, ended_at)
       values ($1, $2, $3, 40, $4, $5)`,
      [orgA.id, extras.legacyBuildingId, formerLandlord.entityId, isoDate(-730), isoDate(-180)],
    ],
    [
      `insert into public.building_owners
         (org_id, building_id, owner_id, share_percent, is_primary, started_at)
       values ($1, $2, $3, 100, true, $4)`,
      [orgA.id, extras.legacyBuildingId, orgA.landlord.entityId, isoDate(-180)],
    ],
    [
      `insert into public.units
         (id, org_id, building_id, unit_number, floor, type, status, market_rent_baisa)
       values ($1, $2, $3, '301', 3, 'apartment', 'occupied', 600000)`,
      [extras.legacyUnitId, orgA.id, extras.legacyBuildingId],
    ],
    [
      `insert into public.tenants (id, org_id, name_en, name_ar, phone, civil_id)
       values ($1, $2, 'Hamed Al Kindi', 'حامد الكندي', '+968 9900 0006', 'CI-orga-T3')`,
      [extras.legacyTenantId, orgA.id],
    ],
    [
      `insert into public.contracts
         (id, org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
          payment_frequency, deposit_baisa, status)
       values ($1, $2, $3, $4, $5, $6, 600000, 'monthly', 600000, 'active')`,
      [
        extras.legacyContractId,
        orgA.id,
        extras.legacyUnitId,
        extras.legacyTenantId,
        isoDate(-730),
        isoDate(365),
      ],
    ],
    [
      `insert into public.payments
         (id, org_id, contract_id, amount_baisa, method, received_at, received_by)
       values ($1, $2, $3, 1000000, 'cheque', $4, $5)`,
      [extras.legacyPaymentId, orgA.id, extras.legacyContractId, isoStamp(-365), orgA.staff.authId],
    ],
  ]

  for (const [sql, params] of [...a.authRows, ...b.authRows, ...readOnly.authRows, ...extraAuth]) {
    await db.query(sql, params)
  }

  // One transaction: the sum-to-100 constraint trigger is deferred to commit,
  // so every share of a building has to land before that commit happens.
  await asRole(db, { role: "service_role" }, async (tx) => {
    for (const [sql, params] of [
      ...a.statements,
      ...b.statements,
      ...readOnly.statements,
      ...extraStatements,
    ]) {
      await tx.query(sql, params)
    }
  })

  return {
    db,
    a: a.org,
    b: b.org,
    readOnly: readOnly.org,
    tenantTwo,
    formerLandlord,
    platformAdmin,
    contractTwoId: extras.contractTwoId,
    unitTwoId: extras.unitTwoId,
    rentChargeTwoId: extras.rentChargeTwoId,
    paymentTwoId: extras.paymentTwoId,
    documentTwoId: extras.documentTwoId,
    documentPrivateId: extras.documentPrivateId,
    utilityBillTwoId: extras.utilityBillTwoId,
    utilityBillBeforeTenancyId: extras.utilityBillBeforeTenancyId,
    maintenanceTwoId: extras.maintenanceTwoId,
    soleBuildingId: extras.soleBuildingId,
    soleUnitId: extras.soleUnitId,
    soleExpenseId: extras.soleExpenseId,
    documentSoleBuildingId: extras.documentSoleBuildingId,
    legacyBuildingId: extras.legacyBuildingId,
    legacyUnitId: extras.legacyUnitId,
    legacyContractId: extras.legacyContractId,
    legacyPaymentId: extras.legacyPaymentId,
  }
}
