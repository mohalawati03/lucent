import { addDays, addMonths, isoDate, isoStamp, utcDay } from "./dates"
import { omrToBaisa } from "./demo"
import { seedId } from "./ids"
import { BANKS, OMANI_FAMILY, OMANI_MALE_FIRST } from "./reference"
import { emptyRowBag, type SeedWorld } from "./types"
import type { WorldOptions } from "./world"

export const STRESS_SLUG = "stress-test"

export type StressOptions = WorldOptions & {
  units?: number
  contracts?: number
  cheques?: number
  tenants?: number
}

const UNITS_PER_BUILDING = 100

/**
 * The organisation §13 asks for: 5,000 units, 20,000 contracts and 100,000
 * cheques, to prove a large client cannot slow a 40-unit client's dashboard.
 * It is opt-in because generating it takes minutes and nobody wants it in the
 * demo world.
 *
 * It deliberately carries no rent_charges or payments. Those tables would add
 * a quarter of a million rows for no extra evidence — the budgets in §13 are
 * measured on the cheque, contract and unit lists — and the contract-balance
 * trigger would fire once per charge, which turns a slow seed into a stalled
 * one. Extend it here if a rent-ledger screen ever needs proving at scale.
 */
export const buildStressWorld = (options: StressOptions = {}): SeedWorld => {
  // No RNG here at all: every value is a pure function of its index, which is
  // both deterministic and cheap enough to generate 100,000 rows without
  // thinking about it.
  const today = utcDay(options.today ?? new Date())
  const rows = emptyRowBag()

  const unitTarget = options.units ?? 5_000
  const contractTarget = options.contracts ?? 20_000
  const chequeTarget = options.cheques ?? 100_000
  const tenantTarget = options.tenants ?? Math.max(1, Math.round(contractTarget / 3))

  const buildingCount = Math.ceil(unitTarget / UNITS_PER_BUILDING)
  const contractsPerUnit = Math.max(1, Math.round(contractTarget / unitTarget))
  const chequesPerContract = Math.max(1, Math.round(chequeTarget / contractTarget))

  const orgId = seedId("org", STRESS_SLUG)
  const ownerUserId = seedId("user", orgId, "operator")

  rows.organizations.push({
    id: orgId,
    name_en: "Stress Test Holdings",
    name_ar: "شركة اختبار الأداء",
    slug: STRESS_SLUG,
    custom_domain: null,
    logo_url: null,
    primary_color: null,
    accent_color: null,
    cr_number: "9990001",
    vat_number: null,
    phone: "+968 2400 0000",
    email: "ops@stress.example",
    address: "Way 1000, Building 1, Al Khuwair, Muscat",
    governorate: "Muscat",
    default_language: "en",
    timezone: "Asia/Muscat",
    currency: "OMR",
    currency_exponent: 3,
    subscription_status: "active",
    // A seeded showroom, never a customer (0043): flagged at birth like the
    // demo org, so 5,000 fake units can never read as fleet or MRR.
    is_demo: true,
    billing_cycle: "annual",
    billed_units: unitTarget,
    unit_rate_baisa: 650,
    trial_ends_at: null,
    current_period_start: isoStamp(addDays(today, -90)),
    current_period_end: isoStamp(addDays(today, 275)),
    grace_period_ends_at: null,
    created_at: isoStamp(addDays(today, -1_500), 8, 0),
    updated_at: isoStamp(today, 8, 0),
  })

  rows.org_settings.push({
    org_id: orgId,
    receipt_prefix: "STR-",
    receipt_next_number: 1,
    contract_prefix: "STR-C-",
    // Contract numbers are supplied below rather than left to the trigger, so
    // the counter is advanced past them by hand. The trigger only fills a null.
    contract_next_number: contractTarget + 1,
    notification_preferences_json: {},
    fiscal_year_start_month: 1,
    created_at: isoStamp(addDays(today, -1_500), 8, 0),
    updated_at: isoStamp(addDays(today, -1_500), 8, 0),
  })

  rows.org_products.push({
    id: seedId("org_product", orgId, "property"),
    org_id: orgId,
    product: "property",
    status: "active",
    billed_quantity: unitTarget,
    unit_rate_baisa: 650,
    billing_cycle: "annual",
    activated_at: isoStamp(addDays(today, -1_500)),
    current_period_start: isoStamp(addDays(today, -90)),
    current_period_end: isoStamp(addDays(today, 275)),
    cancelled_at: null,
    created_at: isoStamp(addDays(today, -1_500), 8, 0),
    updated_at: isoStamp(addDays(today, -1_500), 8, 0),
  })

  rows.users.push({
    id: ownerUserId,
    org_id: orgId,
    name: "Stress Operator",
    phone: "+968 9000 0000",
    email: "operator@stress.example",
    language: "en",
    avatar_url: null,
    last_seen_at: isoStamp(today, 8, 0),
    is_active: true,
    created_at: isoStamp(addDays(today, -1_500), 8, 0),
    updated_at: isoStamp(today, 8, 0),
  })

  rows.user_product_roles.push({
    id: seedId("user_product_role", ownerUserId, "property"),
    org_id: orgId,
    user_id: ownerUserId,
    product: "property",
    role: "owner",
    granted_by: null,
    granted_at: isoStamp(addDays(today, -1_500), 8, 0),
    created_at: isoStamp(addDays(today, -1_500), 8, 0),
    updated_at: isoStamp(addDays(today, -1_500), 8, 0),
  })

  const ownerCount = Math.max(2, Math.ceil(buildingCount * 1.2))
  const ownerIds: string[] = []
  for (let index = 0; index < ownerCount; index += 1) {
    const id = seedId("stress-owner", orgId, index)
    ownerIds.push(id)
    rows.owners.push({
      id,
      org_id: orgId,
      name_en: `${OMANI_MALE_FIRST[index % OMANI_MALE_FIRST.length].en} ${
        OMANI_FAMILY[index % OMANI_FAMILY.length].en
      } ${index}`,
      name_ar: `${OMANI_MALE_FIRST[index % OMANI_MALE_FIRST.length].ar} ${
        OMANI_FAMILY[index % OMANI_FAMILY.length].ar
      } ${index}`,
      phone: `+968 9${String(100_000 + index).slice(0, 3)} ${String(1_000 + index).slice(0, 4)}`,
      email: `owner${index}@stress.example`,
      civil_id: `9${String(1_000_000 + index)}`,
      cr_number: null,
      nationality: "Omani",
      bank_name: BANKS[index % BANKS.length].en,
      bank_account: String(100_000_000 + index),
      iban: null,
      management_fee_percent: 5,
      portal_user_id: null,
      notes: null,
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(addDays(today, -1_400), 8, 0),
      updated_at: isoStamp(addDays(today, -1_400), 8, 0),
    })
  }

  const tenantIds: string[] = []
  for (let index = 0; index < tenantTarget; index += 1) {
    const id = seedId("stress-tenant", orgId, index)
    tenantIds.push(id)
    rows.tenants.push({
      id,
      org_id: orgId,
      name_en: `${OMANI_MALE_FIRST[index % OMANI_MALE_FIRST.length].en} ${
        OMANI_FAMILY[(index * 7) % OMANI_FAMILY.length].en
      } ${index}`,
      name_ar: `${OMANI_MALE_FIRST[index % OMANI_MALE_FIRST.length].ar} ${
        OMANI_FAMILY[(index * 7) % OMANI_FAMILY.length].ar
      } ${index}`,
      phone: `+968 7${String(100_000 + index).slice(0, 3)} ${String(1_000 + index).slice(0, 4)}`,
      email: `tenant${index}@stress.example`,
      civil_id: `9${String(2_000_000 + index)}`,
      passport_number: null,
      nationality: "Omani",
      employer: null,
      employer_phone: null,
      emergency_contact_name: null,
      emergency_contact_phone: null,
      portal_user_id: null,
      notes: null,
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(addDays(today, -1_300), 8, 0),
      updated_at: isoStamp(addDays(today, -1_300), 8, 0),
    })
  }

  const unitIds: string[] = []
  let unitsMade = 0

  for (let b = 0; b < buildingCount; b += 1) {
    const buildingId = seedId("stress-building", orgId, b)

    rows.buildings.push({
      id: buildingId,
      org_id: orgId,
      name_en: `Stress Building ${b + 1}`,
      name_ar: `مبنى الاختبار ${b + 1}`,
      address_en: `Way ${3_000 + b}, Building ${b + 1}, Al Khuwair, Muscat`,
      address_ar: `سكة ${3_000 + b}، مبنى ${b + 1}، الخوير، مسقط`,
      area: "Al Khuwair",
      governorate: "Muscat",
      municipality_number: `MCT/ST/${String(b + 1).padStart(5, "0")}`,
      plot_number: `${b + 1}/${3_000 + b}`,
      latitude: null,
      longitude: null,
      year_built: 2010 + (b % 12),
      total_units: 0,
      vacant_units: 0,
      notes: null,
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(addDays(today, -1_400), 8, 0),
      updated_at: isoStamp(addDays(today, -1_400), 8, 0),
    })

    // One in five buildings is jointly owned, so the share-adjusted owner
    // queries are exercised at scale rather than only on the demo org.
    if (b % 5 === 0) {
      const first = ownerIds[b % ownerIds.length]
      const second = ownerIds[(b + 1) % ownerIds.length]
      rows.building_owners.push(
        stressOwnership(orgId, buildingId, first, 50, true, today),
        stressOwnership(orgId, buildingId, second, 50, false, today)
      )
    } else {
      rows.building_owners.push(
        stressOwnership(orgId, buildingId, ownerIds[b % ownerIds.length], 100, true, today)
      )
    }

    for (let u = 0; u < UNITS_PER_BUILDING && unitsMade < unitTarget; u += 1) {
      const floor = Math.floor(u / 4) + 1
      const unitNumber = `${floor}0${(u % 4) + 1}`
      const unitId = seedId("stress-unit", buildingId, unitNumber)
      const vacant = unitsMade % 11 === 0

      unitIds.push(unitId)
      unitsMade += 1

      rows.units.push({
        id: unitId,
        org_id: orgId,
        building_id: buildingId,
        unit_number: unitNumber,
        floor,
        type: "apartment",
        bedrooms: (u % 3) + 1,
        bathrooms: (u % 2) + 1,
        area_sqm: 80 + (u % 60),
        furnished: u % 4 === 0,
        status: vacant ? "vacant" : "occupied",
        market_rent_baisa: omrToBaisa(250 + (u % 20) * 10),
        electricity_account: `4${String(1_000_000 + unitsMade)}`,
        water_account: `D${String(1_000_000 + unitsMade)}`,
        vacant_since: vacant ? isoDate(addDays(today, -(unitsMade % 220) - 5)) : null,
        notes: null,
        deleted_at: null,
        deleted_by: null,
        created_at: isoStamp(addDays(today, -1_350), 8, 0),
        updated_at: isoStamp(addDays(today, -1_350), 8, 0),
      })
    }
  }

  const chequeStatuses = [
    "pending",
    "deposited",
    "cleared",
    "cleared",
    "cleared",
    "bounced",
    "replaced",
    "returned",
    "cancelled",
  ]

  let contractsMade = 0
  let chequesMade = 0

  for (let index = 0; index < unitIds.length && contractsMade < contractTarget; index += 1) {
    const unitId = unitIds[index]

    for (let term = 0; term < contractsPerUnit && contractsMade < contractTarget; term += 1) {
      // term 0 is the live contract; each further term steps a year back.
      const end = addMonths(today, 6 - term * 12)
      const start = addDays(addMonths(end, -12), 1)
      const contractId = seedId("stress-contract", unitId, term)
      const rentBaisa = omrToBaisa(250 + (index % 20) * 10 - term * 5)
      contractsMade += 1

      rows.contracts.push({
        id: contractId,
        org_id: orgId,
        unit_id: unitId,
        tenant_id: tenantIds[(index * 3 + term) % tenantIds.length],
        contract_number: `STR-C-${String(contractsMade).padStart(6, "0")}`,
        start_date: isoDate(start),
        end_date: isoDate(end),
        rent_baisa: rentBaisa,
        payment_frequency: "quarterly",
        deposit_baisa: rentBaisa,
        deposit_returned_baisa: 0,
        deposit_returned_at: null,
        municipality_attested: term === 0,
        attestation_number: null,
        attested_at: null,
        status: term === 0 ? "active" : "expired",
        renewed_from_contract_id: null,
        terminated_at: null,
        termination_reason: null,
        balance_baisa: 0,
        notes: null,
        deleted_at: null,
        deleted_by: null,
        created_at: isoStamp(start, 8, 0),
        updated_at: isoStamp(start, 8, 0),
      })

      for (let c = 0; c < chequesPerContract && chequesMade < chequeTarget; c += 1) {
        const dueDate = addMonths(start, c * 3)
        chequesMade += 1

        rows.cheques.push({
          id: seedId("stress-cheque", contractId, c),
          org_id: orgId,
          contract_id: contractId,
          cheque_number: `S${String(chequesMade).padStart(7, "0")}`,
          bank_name: BANKS[chequesMade % BANKS.length].en,
          account_name: `Tenant ${(index * 3 + term) % tenantIds.length}`,
          amount_baisa: rentBaisa * 3,
          due_date: isoDate(dueDate),
          status: dueDate > today ? "pending" : chequeStatuses[chequesMade % chequeStatuses.length],
          deposited_at: dueDate > today ? null : isoStamp(addDays(dueDate, 2), 10, 0),
          cleared_at: null,
          bounced_at: null,
          bounce_reason: null,
          // Chains are left unlinked here on purpose: the replacement graph is
          // demo texture, not a performance characteristic.
          replaced_by_cheque_id: null,
          image_url: null,
          notes: null,
          deleted_at: null,
          deleted_by: null,
          created_at: isoStamp(start, 8, 0),
          updated_at: isoStamp(start, 8, 0),
        })
      }
    }
  }

  // Any cheques still owed after every contract has its share are hung off the
  // live contracts, so the requested total is met exactly.
  if (chequesMade < chequeTarget) {
    const liveContracts = rows.contracts.filter((row) => row.status === "active")
    let cursor = 0
    while (chequesMade < chequeTarget && liveContracts.length > 0) {
      const contract = liveContracts[cursor % liveContracts.length]
      const extra = Math.floor(cursor / liveContracts.length) + 100
      chequesMade += 1
      cursor += 1

      rows.cheques.push({
        id: seedId("stress-cheque", String(contract.id), extra),
        org_id: orgId,
        contract_id: contract.id,
        cheque_number: `S${String(chequesMade).padStart(7, "0")}`,
        bank_name: BANKS[chequesMade % BANKS.length].en,
        account_name: "Overflow schedule",
        amount_baisa: Number(contract.rent_baisa) * 3,
        due_date: isoDate(addDays(today, (chequesMade % 180) + 1)),
        status: "pending",
        deposited_at: null,
        cleared_at: null,
        bounced_at: null,
        bounce_reason: null,
        replaced_by_cheque_id: null,
        image_url: null,
        notes: null,
        deleted_at: null,
        deleted_by: null,
        created_at: isoStamp(today, 8, 0),
        updated_at: isoStamp(today, 8, 0),
      })
    }
  }

  return {
    label: "Stress Test Holdings",
    slugs: [STRESS_SLUG],
    orgIds: [orgId],
    authUsers: [{ id: ownerUserId, email: "operator@stress.example", name: "Stress Operator" }],
    rows,
  }
}

const stressOwnership = (
  orgId: string,
  buildingId: string,
  ownerId: string,
  sharePercent: number,
  isPrimary: boolean,
  today: Date
) => ({
  id: seedId("stress-building-owner", buildingId, ownerId),
  org_id: orgId,
  building_id: buildingId,
  owner_id: ownerId,
  share_percent: sharePercent,
  is_primary: isPrimary,
  started_at: isoDate(addDays(today, -1_400)),
  ended_at: null,
  notes: null,
  created_at: isoStamp(addDays(today, -1_400), 8, 0),
  updated_at: isoStamp(addDays(today, -1_400), 8, 0),
})
