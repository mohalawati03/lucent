import { addDays, addMonths, isoDate, isoStamp, startOfMonth } from "./dates"
import { seedId } from "./ids"
import {
  BANKS,
  BASE_RENT_OMR,
  BUILDING_PLANS,
  EMPLOYERS,
  NATIONALITY_POOLS,
  NATIONALITY_WEIGHTS,
  type BuildingPlan,
} from "./reference"
import type { Rng } from "./rng"
import { emptyRowBag, type AuthUser, type RowBag } from "./types"

export const DEMO_SLUG = "al-manara"
export const DEMO_ORG_ID = seedId("org", DEMO_SLUG)

export type StaffRef = { id: string; name: string; role: "owner" | "manager" | "staff" }
export type OwnerRef = { id: string; nameEn: string; nameAr: string }
export type BuildingRef = {
  id: string
  key: string
  nameEn: string
  plan: BuildingPlan
}
export type UnitRef = {
  id: string
  buildingId: string
  buildingKey: string
  unitNumber: string
  floor: number
  type: string
  bedrooms: number | null
  marketRentBaisa: number
  status: "vacant" | "occupied" | "reserved" | "maintenance"
  /** 0056: a company that leases an income source (a billboard, an antenna,
   *  ATM or vending space). leases.ts lets the unit to it, on an annual
   *  cheque, instead of drawing a resident from the tenant pool. */
  lessee?: TenantRef
}
export type TenantRef = {
  id: string
  nameEn: string
  nameAr: string
  phone: string
  bank: string
  nationality: string
}

export type DemoContext = {
  rng: Rng
  today: Date
  orgId: string
  rows: RowBag
  authUsers: AuthUser[]
  staff: StaffRef[]
  owners: OwnerRef[]
  buildings: BuildingRef[]
  units: UnitRef[]
  tenants: TenantRef[]
  /** Cursor into the tenant pool; leases.ts hands them out in order. */
  tenantCursor: number
  /** unit id -> the lease in force today, filled by leases.ts. */
  currentLease: Map<string, { contractId: string; tenantId: string }>
}

export const omrToBaisa = (omr: number): number => Math.round(omr) * 1000

/** Omani mobiles are +968 7xxx xxxx or 9xxx xxxx; landlines are 2x xxx xxx. */
export const mobileNumber = (rng: Rng): string =>
  `+968 ${rng.pick([7, 9])}${rng.int(100, 999)} ${rng.int(1000, 9999)}`

const civilId = (rng: Rng): string => `9${rng.int(1_000_000, 9_999_999)}`

const crNumber = (rng: Rng): string => `99${rng.int(10_000, 99_999)}`

const ibanFor = (rng: Rng): string =>
  `OM${rng.int(10, 98)}${rng.int(100, 999)}${String(rng.int(0, 999_999_999)).padStart(9, "0")}${String(
    rng.int(0, 9_999_999)
  ).padStart(7, "0")}`

const emailFrom = (nameEn: string, domain: string): string =>
  `${nameEn.toLowerCase().replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "")}@${domain}`

const takeTenant = (ctx: DemoContext): TenantRef => {
  const tenant = ctx.tenants[ctx.tenantCursor]
  if (!tenant) throw new Error("tenant pool exhausted — raise TENANT_POOL_SIZE")
  ctx.tenantCursor += 1
  return tenant
}

export const nextTenant = takeTenant

const TENANT_POOL_SIZE = 175

/**
 * Vacancy ages in days. Three sit beyond 30 days, which is what populates the
 * dashboard's "units vacant > 30 days" queue row; the rest are ordinary
 * turnover a manager would not act on.
 */
const VACANT_AGES = [3, 11, 19, 24, 27, 41, 118, 286]
const RESERVED_UNITS = 3
const MAINTENANCE_UNITS = 3

export const buildDemoBase = (rng: Rng, today: Date): DemoContext => {
  const ctx: DemoContext = {
    rng,
    today,
    orgId: DEMO_ORG_ID,
    rows: emptyRowBag(),
    authUsers: [],
    staff: [],
    owners: [],
    buildings: [],
    units: [],
    tenants: [],
    tenantCursor: 0,
    currentLease: new Map(),
  }

  addOrganisation(ctx)
  addStaff(ctx)
  addOwners(ctx)
  addBuildings(ctx)
  addUnits(ctx)
  addOwnership(ctx)
  addTenants(ctx)
  addIncomeSources(ctx)

  return ctx
}

/**
 * 0056: what a building earns besides its flats and shops — the rooftop
 * billboard, a telecom antenna, an ATM in the lobby, a vending corner and two
 * parking bays let on their own. Each is let like a unit and is not one: it
 * stays out of occupancy, the building's count and the bill. The billboard's
 * municipality permit runs out inside 60 days, so the alert has something to
 * say on any day the seed is run.
 */
const INCOME_PLAN: {
  building: string
  unitNumber: string
  type: "billboard" | "antenna" | "atm" | "vending" | "parking"
  rentOmr: number
  areaSqm: number
  permit?: { number: string; daysLeft: number }
  lessee?: { key: string; nameEn: string; nameAr: string }
}[] = [
  {
    building: "bausher-plaza",
    unitNumber: "BB-1",
    type: "billboard",
    rentOmr: 450,
    areaSqm: 48,
    permit: { number: "MCT/ADV/2025/0412", daysLeft: 41 },
    lessee: { key: "gulf-outdoor", nameEn: "Gulf Outdoor Media LLC", nameAr: "شركة الخليج للإعلانات الخارجية ش.م.م" },
  },
  {
    building: "al-ghubra-heights",
    unitNumber: "ANT-1",
    type: "antenna",
    rentOmr: 400,
    areaSqm: 20,
    permit: { number: "TRA/ANT/2024/1187", daysLeft: 214 },
    lessee: { key: "sama-towers", nameEn: "Sama Towers Telecom LLC", nameAr: "شركة سما للأبراج والاتصالات ش.م.م" },
  },
  {
    building: "al-noor",
    unitNumber: "ATM-1",
    type: "atm",
    rentOmr: 300,
    areaSqm: 4,
    lessee: { key: "khaleej-exchange", nameEn: "Bahjat Al Khaleej Exchange LLC", nameAr: "شركة بهجة الخليج للصرافة ش.م.م" },
  },
  {
    building: "mawaleh-residences",
    unitNumber: "VM-1",
    type: "vending",
    rentOmr: 60,
    areaSqm: 2,
    lessee: { key: "fresh-corner", nameEn: "Fresh Corner Vending LLC", nameAr: "شركة الركن الطازج للبيع الآلي ش.م.م" },
  },
  { building: "al-noor", unitNumber: "P-01", type: "parking", rentOmr: 25, areaSqm: 13 },
  { building: "al-noor", unitNumber: "P-02", type: "parking", rentOmr: 25, areaSqm: 13 },
]

const addIncomeSources = (ctx: DemoContext): void => {
  const { rng, today, orgId } = ctx
  const byKey = new Map(ctx.buildings.map((building) => [building.key, building]))

  INCOME_PLAN.forEach((plan, index) => {
    const building = byKey.get(plan.building)
    if (!building) throw new Error(`unknown building ${plan.building}`)
    const id = seedId("unit", building.id, plan.unitNumber)

    let lessee: TenantRef | undefined
    if (plan.lessee) {
      const tenantId = seedId("tenant", orgId, plan.lessee.key)
      const phone = `+968 24${rng.int(100_000, 999_999)}`
      ctx.rows.tenants.push({
        id: tenantId,
        org_id: orgId,
        name_en: plan.lessee.nameEn,
        name_ar: plan.lessee.nameAr,
        phone,
        email: emailFrom(plan.lessee.nameEn.replace(/ LLC$/, ""), "example.om"),
        civil_id: null,
        passport_number: null,
        nationality: "Omani",
        employer: null,
        employer_phone: null,
        emergency_contact_name: null,
        emergency_contact_phone: null,
        portal_user_id: null,
        cr_number: crNumber(rng),
        cr_expiry_date: isoDate(addDays(today, rng.int(140, 520))),
        notes: null,
        deleted_at: null,
        deleted_by: null,
        created_at: isoStamp(addDays(today, -310 + index * 5), 13, 30),
        updated_at: isoStamp(addDays(today, -310 + index * 5), 13, 30),
      })
      lessee = {
        id: tenantId,
        nameEn: plan.lessee.nameEn,
        nameAr: plan.lessee.nameAr,
        phone,
        bank: rng.pick(BANKS).en,
        nationality: "Omani",
      }
    }

    ctx.rows.units.push({
      id,
      org_id: orgId,
      building_id: building.id,
      unit_number: plan.unitNumber,
      floor: null,
      type: plan.type,
      bedrooms: null,
      bathrooms: null,
      area_sqm: plan.areaSqm,
      furnished: false,
      status: "occupied",
      market_rent_baisa: omrToBaisa(plan.rentOmr),
      electricity_account: null,
      water_account: null,
      vacant_since: null,
      permit_number: plan.permit?.number ?? null,
      permit_expiry_date: plan.permit ? isoDate(addDays(today, plan.permit.daysLeft)) : null,
      notes: null,
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(addDays(today, -315), 12, 30),
      updated_at: isoStamp(addDays(today, -315), 12, 30),
    })

    ctx.units.push({
      id,
      buildingId: building.id,
      buildingKey: building.key,
      unitNumber: plan.unitNumber,
      floor: 0,
      type: plan.type,
      bedrooms: null,
      marketRentBaisa: omrToBaisa(plan.rentOmr),
      status: "occupied",
      lessee,
    })
  })
}

const addOrganisation = (ctx: DemoContext): void => {
  const { today, orgId } = ctx
  const periodStart = startOfMonth(today)
  const periodEnd = addMonths(periodStart, 1)

  ctx.rows.organizations.push({
    id: orgId,
    name_en: "Al Manara Property Management",
    name_ar: "شركة المنارة لإدارة الأملاك",
    slug: DEMO_SLUG,
    custom_domain: null,
    logo_url: null,
    // A client's own palette, not Lucent's — the white-label path only proves
    // itself when the demo org is visibly not the platform brand.
    // The Branding tab's "Slate" palette — what the live demo office wears.
    // (The first seed's teal and amber were repainted on the live template;
    // a refresh must not bring them back.)
    primary_color: "#2B3242",
    accent_color: "#3C4FA6",
    cr_number: "9917342",
    vat_number: "OM1199001234",
    phone: "+968 2456 7890",
    email: "info@almanara.om",
    address: "Way 3011, Building 218, Office 4, Al Khuwair, Muscat",
    governorate: "Muscat",
    default_language: "ar",
    timezone: "Asia/Muscat",
    currency: "OMR",
    currency_exponent: 3,
    subscription_status: "active",
    // The 0043 quarantine flag, written at birth: a re-seed must never hand
    // the founder a mannequin that counts as revenue or a client. 0043's own
    // UPDATE stamps rows that predate it; this is the flag's home from now on.
    is_demo: true,
    billing_cycle: "monthly",
    trial_ends_at: isoStamp(addDays(today, -318)),
    current_period_start: isoStamp(periodStart),
    current_period_end: isoStamp(periodEnd),
    grace_period_ends_at: null,
    created_at: isoStamp(addDays(today, -332), 8, 12),
    updated_at: isoStamp(addDays(today, -2), 14, 5),
  })

  ctx.rows.org_settings.push({
    org_id: orgId,
    receipt_prefix: "MNR-",
    receipt_next_number: 1,
    contract_prefix: "MNR-C-",
    contract_next_number: 1,
    notification_preferences_json: {
      cheque_due: true,
      cheque_bounced: true,
      contract_expiring: true,
      daily_digest: true,
    },
    fiscal_year_start_month: 1,
    created_at: isoStamp(addDays(today, -332), 8, 14),
    updated_at: isoStamp(addDays(today, -332), 8, 14),
  })

  ctx.rows.org_products.push({
    id: seedId("org_product", orgId, "property"),
    org_id: orgId,
    product: "property",
    status: "active",
    // 0071: the demo office is on the rental plan and shows BOTH sides — it is
    // the showroom for the whole product, sales included.
    plan: "rental",
    price_baisa: 49_000,
    both_modules: true,
    billing_cycle: "monthly",
    activated_at: isoStamp(addDays(today, -318)),
    current_period_start: isoStamp(periodStart),
    current_period_end: isoStamp(periodEnd),
    cancelled_at: null,
    created_at: isoStamp(addDays(today, -332), 8, 15),
    updated_at: isoStamp(periodStart),
  })
}

const STAFF_PLAN: {
  key: string
  nameEn: string
  nameAr: string
  role: "owner" | "manager" | "staff"
  language: "en" | "ar"
}[] = [
  {
    key: "nasser",
    nameEn: "Nasser Al Amri",
    nameAr: "ناصر العامري",
    role: "owner",
    language: "ar",
  },
  {
    key: "sultan",
    nameEn: "Sultan Al Farsi",
    nameAr: "سلطان الفارسي",
    role: "manager",
    language: "ar",
  },
  {
    key: "layla",
    nameEn: "Layla Al Riyami",
    nameAr: "ليلى الريامي",
    role: "staff",
    language: "ar",
  },
  {
    key: "anil",
    nameEn: "Anil Varghese",
    nameAr: "أنيل فارغيز",
    role: "staff",
    language: "en",
  },
]

const addStaff = (ctx: DemoContext): void => {
  const { rng, today, orgId } = ctx
  const ownerUserId = seedId("user", orgId, STAFF_PLAN[0].key)

  STAFF_PLAN.forEach((plan, index) => {
    const id = seedId("user", orgId, plan.key)
    const email = emailFrom(plan.nameEn, "almanara.om")

    ctx.authUsers.push({ id, email, name: plan.nameEn })

    ctx.rows.users.push({
      id,
      org_id: orgId,
      /* BOTH SCRIPTS, always. public.users.name is the LATIN form (0036) — what
         an English screen, a PDF letterhead and an invoice carry — and name_ar
         is the Arabic one, which an Arabic surface uses and every other surface
         ignores. The plan has carried both spellings all along; the row used to
         keep only the one matching the person's own reading language, which is
         why an English reader was greeted in Arabic by an office whose staff
         happen to read Arabic. A person's language is a preference, not a fact
         about their name. */
      name: plan.nameEn,
      name_ar: plan.nameAr,
      phone: mobileNumber(rng),
      email,
      language: plan.language,
      avatar_url: null,
      last_seen_at: isoStamp(addDays(today, -index), 8 + index, 20),
      is_active: true,
      created_at: isoStamp(addDays(today, -332 + index * 9), 9, 0),
      updated_at: isoStamp(addDays(today, -index), 8 + index, 20),
    })

    ctx.rows.user_product_roles.push({
      id: seedId("user_product_role", id, "property"),
      org_id: orgId,
      user_id: id,
      product: "property",
      role: plan.role,
      granted_by: index === 0 ? null : ownerUserId,
      granted_at: isoStamp(addDays(today, -332 + index * 9), 9, 5),
      created_at: isoStamp(addDays(today, -332 + index * 9), 9, 5),
      updated_at: isoStamp(addDays(today, -332 + index * 9), 9, 5),
    })

    ctx.staff.push({ id, name: plan.nameEn, role: plan.role })
  })
}

const OWNER_PLAN: {
  key: string
  nameEn: string
  nameAr: string
  isCompany?: boolean
  feePercent: number
  hasPortal?: boolean
}[] = [
  {
    key: "salim-al-habsi",
    nameEn: "Salim bin Khalfan Al Habsi",
    nameAr: "سالم بن خلفان الحبسي",
    feePercent: 5,
    hasPortal: true,
  },
  {
    key: "aisha-al-balushi",
    nameEn: "Aisha bint Nasser Al Balushi",
    nameAr: "عائشة بنت ناصر البلوشي",
    feePercent: 5,
    hasPortal: true,
  },
  {
    key: "khalid-al-rawahi",
    nameEn: "Khalid bin Sultan Al Rawahi",
    nameAr: "خالد بن سلطان الرواحي",
    feePercent: 6,
  },
  {
    key: "fatma-al-kindi",
    nameEn: "Fatma bint Said Al Kindi",
    nameAr: "فاطمة بنت سعيد الكندي",
    feePercent: 7.5,
    hasPortal: true,
  },
  {
    key: "hamad-al-kindi",
    nameEn: "Hamad bin Said Al Kindi",
    nameAr: "حمد بن سعيد الكندي",
    feePercent: 7.5,
  },
  {
    key: "muna-al-kindi",
    nameEn: "Muna bint Said Al Kindi",
    nameAr: "منى بنت سعيد الكندي",
    feePercent: 7.5,
  },
  {
    key: "yousuf-al-zadjali",
    nameEn: "Yousuf bin Abdullah Al Zadjali",
    nameAr: "يوسف بن عبدالله الزدجالي",
    feePercent: 5,
  },
  {
    key: "talal-al-siyabi",
    nameEn: "Talal bin Nasser Al Siyabi",
    nameAr: "طلال بن ناصر السيابي",
    feePercent: 5,
  },
  {
    key: "al-wafi-trading",
    nameEn: "Al Wafi Trading LLC",
    nameAr: "شركة الوافي للتجارة ش.م.م",
    isCompany: true,
    feePercent: 4,
  },
]

const addOwners = (ctx: DemoContext): void => {
  const { rng, today, orgId } = ctx

  OWNER_PLAN.forEach((plan, index) => {
    const id = seedId("owner", orgId, plan.key)
    const bank = rng.pick(BANKS).en
    const email = emailFrom(plan.nameEn.replace(/ (bin|bint) /g, " "), "mail.om")
    const portalUserId = plan.hasPortal ? seedId("portal-owner", id) : null

    if (portalUserId) {
      ctx.authUsers.push({ id: portalUserId, email, name: plan.nameEn })
    }

    ctx.rows.owners.push({
      id,
      org_id: orgId,
      name_en: plan.nameEn,
      name_ar: plan.nameAr,
      phone: mobileNumber(rng),
      email,
      civil_id: plan.isCompany ? null : civilId(rng),
      cr_number: plan.isCompany ? crNumber(rng) : null,
      nationality: "Omani",
      bank_name: bank,
      bank_account: String(rng.int(1_000_000_00, 9_999_999_99)),
      iban: ibanFor(rng),
      management_fee_percent: plan.feePercent,
      portal_user_id: portalUserId,
      notes: null,
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(addDays(today, -330 + index * 4), 10, 0),
      updated_at: isoStamp(addDays(today, -330 + index * 4), 10, 0),
    })

    ctx.owners.push({ id, nameEn: plan.nameEn, nameAr: plan.nameAr })
  })
}

const addBuildings = (ctx: DemoContext): void => {
  const { today, orgId } = ctx

  BUILDING_PLANS.forEach((plan, index) => {
    const id = seedId("building", orgId, plan.key)

    ctx.rows.buildings.push({
      id,
      org_id: orgId,
      name_en: plan.nameEn,
      name_ar: plan.nameAr,
      address_en: plan.addressEn,
      address_ar: plan.addressAr,
      area: plan.area,
      governorate: "Muscat",
      municipality_number: plan.municipalityNumber,
      plot_number: plan.plotNumber,
      latitude: plan.latitude,
      longitude: plan.longitude,
      year_built: plan.yearBuilt,
      // total_units and vacant_units are maintained by trigger from units.
      total_units: 0,
      vacant_units: 0,
      notes: null,
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(addDays(today, -328 + index * 3), 11, 0),
      updated_at: isoStamp(addDays(today, -328 + index * 3), 11, 0),
    })

    ctx.buildings.push({ id, key: plan.key, nameEn: plan.nameEn, plan })
  })
}

/**
 * Ownership deliberately covers every shape the landlord portal has to survive:
 * a sole owner, a 60/40 partnership, an estate split 50/25/25 between three
 * heirs, a building sold from one owner to another mid-year, and an owner who
 * holds more than one building.
 */
const addOwnership = (ctx: DemoContext): void => {
  const { today, orgId, owners, buildings } = ctx
  const byKey = new Map(buildings.map((building) => [building.key, building]))

  const push = (
    buildingKey: string,
    ownerIndex: number,
    sharePercent: number,
    options: { isPrimary?: boolean; startedDaysAgo: number; endedDaysAgo?: number; notes?: string }
  ): void => {
    const building = byKey.get(buildingKey)
    if (!building) throw new Error(`unknown building ${buildingKey}`)
    const owner = owners[ownerIndex]

    ctx.rows.building_owners.push({
      id: seedId("building_owner", building.id, owner.id, options.startedDaysAgo),
      org_id: orgId,
      building_id: building.id,
      owner_id: owner.id,
      share_percent: sharePercent,
      is_primary: options.isPrimary ?? false,
      started_at: isoDate(addDays(today, -options.startedDaysAgo)),
      ended_at:
        options.endedDaysAgo === undefined
          ? null
          : isoDate(addDays(today, -options.endedDaysAgo)),
      notes: options.notes ?? null,
      created_at: isoStamp(addDays(today, -options.startedDaysAgo), 11, 30),
      updated_at: isoStamp(addDays(today, -options.startedDaysAgo), 11, 30),
    })
  }

  push("al-noor", 0, 100, { isPrimary: true, startedDaysAgo: 328 })

  push("bait-al-zahra", 1, 60, { isPrimary: true, startedDaysAgo: 325 })
  push("bait-al-zahra", 2, 40, { startedDaysAgo: 325 })

  push("al-ghubra-heights", 3, 50, {
    isPrimary: true,
    startedDaysAgo: 322,
    notes: "Estate of Said Al Kindi, divided between three heirs",
  })
  push("al-ghubra-heights", 4, 25, { startedDaysAgo: 322 })
  push("al-ghubra-heights", 5, 25, { startedDaysAgo: 322 })

  // Sold mid-year. The closed row is what lets a statement for last spring use
  // the shares that applied then rather than today's (§9).
  push("qurum-gardens", 6, 100, {
    startedDaysAgo: 319,
    endedDaysAgo: 140,
    notes: "Sold to Salim bin Khalfan Al Habsi",
  })
  push("qurum-gardens", 0, 100, {
    isPrimary: true,
    startedDaysAgo: 140,
    notes: "Purchased from Yousuf bin Abdullah Al Zadjali",
  })

  push("mawaleh-residences", 7, 50, { isPrimary: true, startedDaysAgo: 316 })
  push("mawaleh-residences", 8, 50, { startedDaysAgo: 316 })

  push("bausher-plaza", 2, 100, { isPrimary: true, startedDaysAgo: 313 })
}

const unitTypeFor = (plan: BuildingPlan, floor: number): string => {
  if (floor === 0 && plan.groundShops > 0) return "shop"
  return plan.upperType
}

const areaFor = (rng: Rng, type: string, bedrooms: number): number => {
  if (type === "shop") return rng.int(45, 90)
  if (type === "office") return rng.int(60, 120)
  if (bedrooms >= 3) return rng.int(160, 200)
  if (bedrooms === 2) return rng.int(105, 140)
  if (bedrooms === 1) return rng.int(70, 90)
  return rng.int(45, 60)
}

const rentFor = (rng: Rng, plan: BuildingPlan, type: string, bedrooms: number): number => {
  const base =
    type === "shop"
      ? BASE_RENT_OMR.shop
      : type === "office"
        ? BASE_RENT_OMR.office
        : bedrooms >= 3
          ? BASE_RENT_OMR.bed3
          : bedrooms === 2
            ? BASE_RENT_OMR.bed2
            : bedrooms === 1
              ? BASE_RENT_OMR.bed1
              : BASE_RENT_OMR.studio

  const jitter = 0.92 + rng.next() * 0.16
  return omrToBaisa(Math.round((base * plan.rentFactor * jitter) / 5) * 5)
}

const addUnits = (ctx: DemoContext): void => {
  const { rng, today, orgId, buildings } = ctx
  const drafts: UnitRef[] = []

  for (const building of buildings) {
    const { plan } = building

    for (let shop = 1; shop <= plan.groundShops; shop += 1) {
      const unitNumber = `G${shop}`
      drafts.push({
        id: seedId("unit", building.id, unitNumber),
        buildingId: building.id,
        buildingKey: building.key,
        unitNumber,
        floor: 0,
        type: "shop",
        bedrooms: null,
        marketRentBaisa: rentFor(rng, plan, "shop", 0),
        status: "occupied",
      })
    }

    for (let floor = 1; floor <= plan.residentialFloors; floor += 1) {
      for (let index = 0; index < plan.unitsPerFloor; index += 1) {
        const unitNumber = `${floor}0${index + 1}`
        const type = unitTypeFor(plan, floor)
        const bedrooms = type === "office" ? null : plan.bedroomPattern[index]

        drafts.push({
          id: seedId("unit", building.id, unitNumber),
          buildingId: building.id,
          buildingKey: building.key,
          unitNumber,
          floor,
          type,
          bedrooms,
          marketRentBaisa: rentFor(rng, plan, type, bedrooms ?? 0),
          status: "occupied",
        })
      }
    }
  }

  // Statuses are dealt from a shuffled deck so vacancies spread across all six
  // buildings instead of clustering in whichever one was generated last.
  const deck = rng.shuffle(drafts)
  const vacantSince = new Map<string, number>()

  VACANT_AGES.forEach((age, index) => {
    deck[index].status = "vacant"
    vacantSince.set(deck[index].id, age)
  })
  for (let i = 0; i < RESERVED_UNITS; i += 1) {
    deck[VACANT_AGES.length + i].status = "reserved"
  }
  for (let i = 0; i < MAINTENANCE_UNITS; i += 1) {
    deck[VACANT_AGES.length + RESERVED_UNITS + i].status = "maintenance"
  }

  for (const unit of drafts) {
    const age = vacantSince.get(unit.id)

    ctx.rows.units.push({
      id: unit.id,
      org_id: orgId,
      building_id: unit.buildingId,
      unit_number: unit.unitNumber,
      floor: unit.floor,
      type: unit.type,
      bedrooms: unit.bedrooms,
      bathrooms: unit.bedrooms === null ? 1 : Math.max(1, unit.bedrooms),
      area_sqm: areaFor(rng, unit.type, unit.bedrooms ?? 0),
      furnished: unit.type === "apartment" && rng.bool(0.25),
      status: unit.status,
      market_rent_baisa: unit.marketRentBaisa,
      electricity_account: `${rng.int(40_000_000, 49_999_999)}${rng.int(10, 99)}`,
      water_account: `D${rng.int(10_000_000, 99_999_999)}`,
      vacant_since: age === undefined ? null : isoDate(addDays(today, -age)),
      notes: null,
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(addDays(today, -320), 12, 0),
      updated_at: isoStamp(addDays(today, -320), 12, 0),
    })

    ctx.units.push(unit)
  }
}

const addTenants = (ctx: DemoContext): void => {
  const { rng, today, orgId } = ctx
  const poolByNationality = new Map(
    NATIONALITY_POOLS.map((pool) => [pool.nationality, pool])
  )
  const usedNames = new Set<string>()

  for (let index = 0; index < TENANT_POOL_SIZE; index += 1) {
    const nationality = rng.weighted(NATIONALITY_WEIGHTS)
    const pool = poolByNationality.get(nationality)
    if (!pool) throw new Error(`no name pool for ${nationality}`)

    let first = rng.pick(pool.first)
    let last = rng.pick(pool.last)
    for (let attempt = 0; attempt < 40 && usedNames.has(`${first.en} ${last.en}`); attempt += 1) {
      first = rng.pick(pool.first)
      last = rng.pick(pool.last)
    }
    usedNames.add(`${first.en} ${last.en}`)

    const nameEn = `${first.en} ${last.en}`
    const nameAr = `${first.ar} ${last.ar}`
    const id = seedId("tenant", orgId, index)
    const isOmani = nationality === "Omani"
    // Only the first few tenants get a portal identity: leases.ts hands the
    // pool out in order, so these are the ones with a live contract to look at.
    const portalUserId = index < 4 ? seedId("portal-tenant", id) : null
    const email = emailFrom(`${nameEn}.${index}`, "example.om")

    if (portalUserId) {
      ctx.authUsers.push({ id: portalUserId, email, name: nameEn })
    }

    ctx.rows.tenants.push({
      id,
      org_id: orgId,
      name_en: nameEn,
      name_ar: nameAr,
      phone: mobileNumber(rng),
      email,
      civil_id: civilId(rng),
      passport_number: isOmani ? null : `${pool.passportPrefix}${rng.int(1_000_000, 9_999_999)}`,
      nationality,
      employer: rng.pick(EMPLOYERS),
      employer_phone: `+968 24${rng.int(100_000, 999_999)}`,
      emergency_contact_name: null,
      emergency_contact_phone: mobileNumber(rng),
      portal_user_id: portalUserId,
      notes: null,
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(addDays(today, -300 + index), 13, 0),
      updated_at: isoStamp(addDays(today, -300 + index), 13, 0),
    })

    ctx.tenants.push({
      id,
      nameEn,
      nameAr,
      phone: `+968 ${rng.int(9100, 9999)} ${rng.int(1000, 9999)}`,
      bank: rng.pick(BANKS).en,
      nationality,
    })
  }
}
