import { addDays, addMonths, isoDate, isoStamp, startOfMonth } from "./dates"
import { mobileNumber, omrToBaisa, type DemoContext, type UnitRef } from "./demo"
import { seedId } from "./ids"
import type { Row } from "./types"

/**
 * The parts of the demo office the website's rental and sales pages describe
 * that the original world (0001–0054) predates: a shop's commercial terms,
 * expenses that repeat, a unit held in its own owner's name (0056–0057), and
 * the whole sales side (0059–0062) — listings inside a building and on their
 * own, agents, offers, a completed sale with its commission split, buyers and
 * their history, a developer and the availability record.
 *
 * Everything is dated from the world's `today`, like the rest of the seed, so
 * "sold twelve days ago" and "the licence runs out in 35 days" stay true on
 * whichever day the demo is refreshed.
 */

const INCOME_TYPES = ["billboard", "parking", "antenna", "atm", "vending"]

type StaffKey = "nasser" | "sultan" | "layla" | "anil"
const STAFF_NAMES: Record<StaffKey, string> = {
  nasser: "Nasser Al Amri",
  sultan: "Sultan Al Farsi",
  layla: "Layla Al Riyami",
  anil: "Anil Varghese",
}

const staffId = (ctx: DemoContext, key: StaffKey): string => {
  const person = ctx.staff.find((s) => s.name === STAFF_NAMES[key])
  if (!person) throw new Error(`no staff member ${key}`)
  return person.id
}

const findRow = (rows: Row[], id: string): Row => {
  const row = rows.find((r) => r.id === id)
  if (!row) throw new Error(`no row ${id}`)
  return row
}

const buildingByKey = (ctx: DemoContext, key: string) => {
  const building = ctx.buildings.find((b) => b.key === key)
  if (!building) throw new Error(`unknown building ${key}`)
  return building
}

const unitIn = (ctx: DemoContext, buildingKey: string, unitNumber: string): UnitRef => {
  const unit = ctx.units.find((u) => u.buildingKey === buildingKey && u.unitNumber === unitNumber)
  if (!unit) throw new Error(`no unit ${buildingKey}/${unitNumber}`)
  return unit
}

/** Notifications the nightly sweep would raise, keyed the way it keys them so
 *  the next sweep sees them as already announced. */
const notify = (
  ctx: DemoContext,
  users: string[],
  n: {
    key: string
    type: string
    titleEn: string
    titleAr: string
    bodyEn: string | null
    bodyAr: string | null
    entityType: string
    entityId: string
    dedupeKey: string | null
    daysAgo: number
    read?: boolean
  }
): void => {
  const at = addDays(ctx.today, -n.daysAgo)
  for (const userId of users) {
    ctx.rows.notifications.push({
      id: seedId("notification", userId, n.key),
      org_id: ctx.orgId,
      user_id: userId,
      type: n.type,
      title_en: n.titleEn,
      title_ar: n.titleAr,
      body_en: n.bodyEn,
      body_ar: n.bodyAr,
      entity_type: n.entityType,
      entity_id: n.entityId,
      dedupe_key: n.dedupeKey,
      read_at: n.read ? isoStamp(addDays(at, 1), 8, 10) : null,
      created_at: isoStamp(at, 6, 0),
      updated_at: isoStamp(at, 6, 0),
    })
  }
}

// ═══════════════════════════════════════════════════════════════════════════
//  The rental side (0056, 0057)
// ═══════════════════════════════════════════════════════════════════════════

/** What each let shop trades as, and how long its municipality licence has. */
const SHOP_TERMS: { activity: string; licenceDays: number; signage: string }[] = [
  {
    activity: "Pharmacy",
    licenceDays: 35,
    signage: "One illuminated fascia sign above the shopfront, at the tenant's cost; removed and made good at the end of the lease.",
  },
  {
    activity: "Café and bakery",
    licenceDays: 210,
    signage: "Fascia sign, and one pavement board during opening hours.",
  },
  {
    activity: "Mobile phones and accessories",
    licenceDays: 280,
    signage: "Fascia sign only; no window vinyl above 1.5 m.",
  },
  { activity: "Laundry and dry cleaning", licenceDays: -6, signage: "Fascia sign only." },
  {
    activity: "Tailoring and abayas",
    licenceDays: 160,
    signage: "Fascia sign and one projecting sign, to a design the landlord approves.",
  },
  {
    activity: "Restaurant (no shisha)",
    licenceDays: 95,
    signage: "Fascia sign; the kitchen extract runs to the roof at the tenant's cost.",
  },
]

const addShopLeaseTerms = (ctx: DemoContext): void => {
  const { rng, today } = ctx
  const managers = [staffId(ctx, "nasser"), staffId(ctx, "sultan")]
  const shops = ctx.units
    .filter((u) => u.type === "shop" && ctx.currentLease.has(u.id))
    .sort((a, b) => (a.buildingKey + a.unitNumber).localeCompare(b.buildingKey + b.unitNumber))

  shops.forEach((unit, index) => {
    const terms = SHOP_TERMS[index % SHOP_TERMS.length]
    const lease = ctx.currentLease.get(unit.id)
    if (!lease) return
    const contract = findRow(ctx.rows.contracts, lease.contractId)
    const tenant = findRow(ctx.rows.tenants, lease.tenantId)
    const started = new Date(`${String(contract.start_date)}T00:00:00Z`)
    const licenceNumber = `MCT/LIC/${started.getUTCFullYear()}/${rng.int(10_000, 99_999)}`
    const licenceExpiry = isoDate(addDays(today, terms.licenceDays))

    contract.licence_number = licenceNumber
    contract.licence_expiry_date = licenceExpiry
    contract.permitted_activity = terms.activity
    contract.signage_rights = terms.signage

    // A shopkeeper trades under a commercial registration; the second one's
    // runs out inside 60 days, which is what the CR alert is for.
    const crDays = index === 1 ? 50 : rng.int(120, 480)
    tenant.cr_number = `99${rng.int(10_000, 99_999)}`
    tenant.cr_expiry_date = isoDate(addDays(today, crDays))

    const where = `${unit.unitNumber}, ${buildingByKey(ctx, unit.buildingKey).nameEn}`
    const whereAr = `${unit.unitNumber}، ${buildingByKey(ctx, unit.buildingKey).plan.nameAr}`
    if (terms.licenceDays > 0 && terms.licenceDays <= 60) {
      notify(ctx, managers, {
        key: `licence:${lease.contractId}`,
        type: "licence_expiring",
        titleEn: `Shop licence expires in ${terms.licenceDays} days: ${where}`,
        titleAr: `رخصة المحل تنتهي خلال ${terms.licenceDays} يومًا: ${whereAr}`,
        bodyEn: `${terms.activity} · licence ${licenceNumber}`,
        bodyAr: `${terms.activity} · الرخصة ${licenceNumber}`,
        entityType: "contract",
        entityId: lease.contractId,
        dedupeKey: `licence_expiring:${lease.contractId}:${licenceExpiry}:60d`,
        daysAgo: 0,
      })
    }
    if (crDays <= 60) {
      notify(ctx, managers, {
        key: `cr:${lease.tenantId}`,
        type: "cr_expiring",
        titleEn: `Tenant CR expires in ${crDays} days: ${String(tenant.name_en)}`,
        titleAr: `السجل التجاري للمستأجر ينتهي خلال ${crDays} يومًا: ${String(tenant.name_ar ?? tenant.name_en)}`,
        bodyEn: `CR ${String(tenant.cr_number)} · ${where}`,
        bodyAr: `السجل ${String(tenant.cr_number)} · ${whereAr}`,
        entityType: "tenant",
        entityId: lease.tenantId,
        dedupeKey: `cr_expiring:${lease.tenantId}:${String(tenant.cr_expiry_date)}:60d`,
        daysAgo: 1,
        read: true,
      })
    }
  })

  // The rooftop billboard's permit (demo.ts gives it 41 days).
  const billboard = ctx.rows.units.find((u) => u.type === "billboard" && u.permit_expiry_date)
  if (billboard) {
    const days = Math.round(
      (new Date(`${String(billboard.permit_expiry_date)}T00:00:00Z`).getTime() - today.getTime()) / 86_400_000
    )
    notify(ctx, managers, {
      key: `permit:${String(billboard.id)}`,
      type: "permit_expiring",
      titleEn: `Permit expires in ${days} days: billboard ${String(billboard.unit_number)}, Bausher Plaza`,
      titleAr: `التصريح ينتهي خلال ${days} يومًا: اللوحة الإعلانية ${String(billboard.unit_number)}، بلازا بوشر`,
      bodyEn: `Permit ${String(billboard.permit_number)}`,
      bodyAr: `التصريح ${String(billboard.permit_number)}`,
      entityType: "unit",
      entityId: String(billboard.id),
      dedupeKey: `permit_expiring:${String(billboard.id)}:${String(billboard.permit_expiry_date)}:60d`,
      daysAgo: 2,
    })
  }
}

/** What a building pays for every month or quarter without anyone keying it. */
const RECURRING: {
  building: string
  category: string
  omr: number
  recurrence: "monthly" | "quarterly"
  monthsAgo: number
  day: number
  vendor: string
}[] = [
  { building: "al-noor", category: "cleaning", omr: 180, recurrence: "monthly", monthsAgo: 8, day: 5, vendor: "Al Riyami Cleaning Services" },
  { building: "al-noor", category: "lifts", omr: 240, recurrence: "quarterly", monthsAgo: 11, day: 12, vendor: "Sohar Elevator Services" },
  { building: "al-ghubra-heights", category: "lifts", omr: 260, recurrence: "quarterly", monthsAgo: 9, day: 20, vendor: "Sohar Elevator Services" },
  { building: "qurum-gardens", category: "cleaning", omr: 150, recurrence: "monthly", monthsAgo: 6, day: 1, vendor: "Al Riyami Cleaning Services" },
  { building: "bausher-plaza", category: "generator", omr: 95, recurrence: "monthly", monthsAgo: 5, day: 15, vendor: "Al Bahja Electrical Services" },
]

const addRecurringExpenses = (ctx: DemoContext): void => {
  const { rng, today, orgId } = ctx

  for (const plan of RECURRING) {
    const building = buildingByKey(ctx, plan.building)
    const first = addDays(addMonths(startOfMonth(today), -plan.monthsAgo), plan.day - 1)
    const step = plan.recurrence === "monthly" ? 1 : 3
    const templateId = seedId("expense", building.id, "recurring", plan.category)
    const row = (id: string, date: Date, template: boolean): Row => ({
      id,
      org_id: orgId,
      building_id: building.id,
      unit_id: null,
      category: plan.category,
      amount_baisa: omrToBaisa(plan.omr),
      tax_baisa: 0,
      expense_date: isoDate(date),
      vendor: plan.vendor,
      invoice_number: `INV-${rng.int(10_000, 99_999)}`,
      document_url: null,
      billable_to_owner: true,
      recurrence: template ? plan.recurrence : "none",
      recurs_until: null,
      recurrence_parent_id: template ? null : templateId,
      notes: template ? "Repeats automatically" : null,
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(date, 6, 15),
      updated_at: isoStamp(date, 6, 15),
    })

    ctx.rows.expenses.push(row(templateId, first, true))
    // Each occurrence is the template's date k steps on, as the generator
    // writes it (anchored, so 31 Jan is followed by 28 Feb and 31 Mar).
    for (let k = 1; ; k += 1) {
      const date = addMonths(first, k * step)
      if (date > today) break
      ctx.rows.expenses.push(row(seedId("expense", templateId, k), date, false))
    }
  }
}

/** 0057: one flat in Qurum Gardens belongs to Hamad Al Kindi alone, not to the
 *  building's owner — its rent is his, on his statement. */
const addUnitHolding = (ctx: DemoContext): void => {
  const unit = unitIn(ctx, "qurum-gardens", "501")
  const owner = ctx.owners[4]
  const since = addDays(ctx.today, -200)
  ctx.rows.unit_owners.push({
    id: seedId("unit_owner", unit.id, owner.id),
    org_id: ctx.orgId,
    unit_id: unit.id,
    owner_id: owner.id,
    share_percent: 100,
    started_at: isoDate(since),
    ended_at: null,
    sale_listing_id: null,
    created_at: isoStamp(since, 10, 0),
    updated_at: isoStamp(since, 10, 0),
  })
}

export const addRentalExtras = (ctx: DemoContext): void => {
  addShopLeaseTerms(ctx)
  addRecurringExpenses(ctx)
  addUnitHolding(ctx)
}

// ═══════════════════════════════════════════════════════════════════════════
//  The sales side (0059–0062)
// ═══════════════════════════════════════════════════════════════════════════

const roundOmr = (omr: number, to: number): number => Math.round(omr / to) * to

type ListingSpec = {
  key: string
  unitId: string
  status: "for_sale" | "under_offer" | "sold" | "withdrawn"
  askingOmr: number
  agent: StaffKey
  commission: number
  share?: number
  published: boolean
  titleEn: string
  titleAr: string
  descriptionEn: string
  descriptionAr: string
  listedDaysAgo: number
  notes?: string
}

const listingRow = (ctx: DemoContext, spec: ListingSpec, extra: Partial<Row> = {}): Row => {
  const listed = addDays(ctx.today, -spec.listedDaysAgo)
  return {
    id: seedId("listing", ctx.orgId, spec.key),
    org_id: ctx.orgId,
    unit_id: spec.unitId,
    status: spec.status,
    asking_price_baisa: omrToBaisa(spec.askingOmr),
    sold_price_baisa: null,
    sold_at: null,
    buyer_owner_id: null,
    agent_name: null,
    agent_phone: null,
    commission_percent: spec.commission,
    notes: spec.notes ?? null,
    agent_user_id: staffId(ctx, spec.agent),
    closing_agent_user_id: null,
    listing_share_percent: spec.share ?? 50,
    published: spec.published,
    published_at: spec.published ? isoStamp(listed, 11, 0) : null,
    title_en: spec.titleEn,
    title_ar: spec.titleAr,
    description_en: spec.descriptionEn || null,
    description_ar: spec.descriptionAr || null,
    deleted_at: null,
    deleted_by: null,
    created_at: isoStamp(listed, 10, 30),
    updated_at: isoStamp(addDays(ctx.today, -Math.min(spec.listedDaysAgo, 3)), 10, 30),
    ...extra,
  }
}

/** A property listed on its own: a site of kind 'standalone' holding one unit. */
const STANDALONE: {
  key: string
  nameEn: string
  nameAr: string
  area: string
  governorate: string
  unitNumber: string
  type: "villa" | "land" | "farm" | "building"
  bedrooms: number | null
  bathrooms: number | null
  areaSqm: number
  status: "vacant" | "occupied"
  attributes: Record<string, string | number | boolean>
  listing: Omit<ListingSpec, "key" | "unitId" | "status">
}[] = [
  {
    key: "villa-ansab",
    nameEn: "Villa 27, Al Ansab",
    nameAr: "فيلا 27، الأنصب",
    area: "Al Ansab",
    governorate: "Muscat",
    unitNumber: "Villa 27",
    type: "villa",
    bedrooms: 5,
    bathrooms: 6,
    areaSqm: 420,
    status: "vacant",
    attributes: { plot_area_sqm: 600, built_area_sqm: 420, floors: 2, parking_spaces: 3, pool: true, maid_room: true },
    listing: {
      askingOmr: 185_000,
      agent: "sultan",
      commission: 2,
      published: true,
      titleEn: "Five-bedroom villa with a pool in Al Ansab",
      titleAr: "فيلا من خمس غرف نوم مع مسبح في الأنصب",
      descriptionEn:
        "A two-storey family villa on a 600 m² corner plot, finished in 2019. Five bedrooms, each with its own bathroom, a maid's room, a private pool and covered parking for three cars. Ten minutes from the airport and the Sultan Qaboos Grand Mosque.",
      descriptionAr:
        "فيلا عائلية من طابقين على قطعة زاوية مساحتها 600 م²، اكتمل بناؤها عام 2019. خمس غرف نوم لكل منها دورة مياه خاصة، وغرفة خادمة، ومسبح خاص، ومظلة لثلاث سيارات. على بعد عشر دقائق من المطار وجامع السلطان قابوس الأكبر.",
      listedDaysAgo: 34,
    },
  },
  {
    key: "plot-barka",
    nameEn: "Plot 1187, Barka",
    nameAr: "قطعة 1187، بركاء",
    area: "Barka",
    governorate: "South Al Batinah",
    unitNumber: "Plot 1187",
    type: "land",
    bedrooms: null,
    bathrooms: null,
    areaSqm: 600,
    status: "vacant",
    attributes: { plot_area_sqm: 600, zoning: "residential", plot_number: "1187", street_width_m: 18, corner: true },
    listing: {
      askingOmr: 24_500,
      agent: "anil",
      commission: 2.5,
      published: true,
      titleEn: "Residential corner plot in Barka, 600 m²",
      titleAr: "أرض سكنية على زاوية في بركاء، 600 م²",
      descriptionEn:
        "A residential plot on the corner of an 18 m street in a fully serviced neighbourhood, two minutes from the Barka coast road. Kroki and title deed are with the office.",
      descriptionAr:
        "أرض سكنية على زاوية شارع بعرض 18 م في حي مكتمل الخدمات، على بعد دقيقتين من الطريق الساحلي في بركاء. الكروكي وسند الملكية لدى المكتب.",
      listedDaysAgo: 21,
    },
  },
  {
    key: "farm-nakhal",
    nameEn: "Farm, Nakhal",
    nameAr: "مزرعة، نخل",
    area: "Nakhal",
    governorate: "South Al Batinah",
    unitNumber: "Farm",
    type: "farm",
    bedrooms: null,
    bathrooms: null,
    areaSqm: 12_000,
    status: "vacant",
    attributes: { plot_area_sqm: 12_000, water_source: "falaj", palm_trees: 240, house: true, crops: "Dates, lime and mango" },
    listing: {
      askingOmr: 95_000,
      agent: "layla",
      commission: 2,
      published: true,
      titleEn: "Working date farm with falaj rights in Nakhal",
      titleAr: "مزرعة نخيل منتجة بحصة في الفلج في نخل",
      descriptionEn:
        "Twelve thousand square metres below the Nakhal fort: 240 palms in production, lime and mango, a share in the falaj and a three-room farmhouse with a majlis.",
      descriptionAr:
        "اثنا عشر ألف متر مربع أسفل قلعة نخل: 240 نخلة منتجة، وليمون ومانجو، وحصة في الفلج، وبيت مزرعة من ثلاث غرف مع مجلس.",
      listedDaysAgo: 16,
    },
  },
  {
    key: "building-ruwi",
    nameEn: "Building 412, Ruwi",
    nameAr: "مبنى 412، روي",
    area: "Ruwi",
    governorate: "Muscat",
    unitNumber: "Building 412",
    type: "building",
    bedrooms: null,
    bathrooms: null,
    areaSqm: 1_600,
    status: "occupied",
    attributes: { floors: 4, units_count: 12, lifts: 1, plot_area_sqm: 450, built_area_sqm: 1_600, annual_income_omr: 54_000 },
    listing: {
      askingOmr: 720_000,
      agent: "sultan",
      commission: 1.5,
      share: 60,
      published: true,
      titleEn: "Fully let residential building in Ruwi, 7.5% yield",
      titleAr: "مبنى سكني مؤجّر بالكامل في روي، عائد 7.5٪",
      descriptionEn:
        "Twelve flats over four floors with a lift, every one let. The rent roll is 54,000 OMR a year; tenancies and their cheques pass to the buyer.",
      descriptionAr:
        "اثنتا عشرة شقة على أربعة طوابق مع مصعد، جميعها مؤجّرة. الإيجار السنوي 54,000 ر.ع.، وتنتقل العقود وشيكاتها إلى المشتري.",
      listedDaysAgo: 48,
    },
  },
]

const addStandaloneListings = (ctx: DemoContext): Map<string, { unitId: string; listingId: string }> => {
  const { today, orgId } = ctx
  const made = new Map<string, { unitId: string; listingId: string }>()

  STANDALONE.forEach((site, index) => {
    const buildingId = seedId("building", orgId, site.key)
    const unitId = seedId("unit", buildingId, site.unitNumber)
    const created = addDays(today, -site.listing.listedDaysAgo - 1)

    ctx.rows.buildings.push({
      id: buildingId,
      org_id: orgId,
      name_en: site.nameEn,
      name_ar: site.nameAr,
      address_en: null,
      address_ar: null,
      area: site.area,
      governorate: site.governorate,
      municipality_number: null,
      plot_number: typeof site.attributes.plot_number === "string" ? site.attributes.plot_number : null,
      latitude: null,
      longitude: null,
      year_built: null,
      total_units: 0,
      vacant_units: 0,
      kind: "standalone",
      sale_enabled: true,
      notes: null,
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(created, 9, 40 + index),
      updated_at: isoStamp(created, 9, 40 + index),
    })

    ctx.rows.units.push({
      id: unitId,
      org_id: orgId,
      building_id: buildingId,
      unit_number: site.unitNumber,
      floor: null,
      type: site.type,
      bedrooms: site.bedrooms,
      bathrooms: site.bathrooms,
      area_sqm: site.areaSqm,
      furnished: false,
      status: site.status,
      market_rent_baisa: 0,
      electricity_account: null,
      water_account: null,
      vacant_since: null,
      attributes: site.attributes,
      notes: null,
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(created, 9, 45 + index),
      updated_at: isoStamp(created, 9, 45 + index),
    })

    const listing = listingRow(ctx, { ...site.listing, key: site.key, unitId, status: "for_sale" })
    ctx.rows.unit_sale_listings.push(listing)
    made.set(site.key, { unitId, listingId: String(listing.id) })
  })

  return made
}

/** Mawaleh Residences: the building Al Wafi built and still sells through the
 *  office — tenanted flats sold as investments, one under offer, one sold. */
const addBuildingSales = (ctx: DemoContext) => {
  const { rng, today, orgId } = ctx
  const mawaleh = buildingByKey(ctx, "mawaleh-residences")
  findRow(ctx.rows.buildings, mawaleh.id).sale_enabled = true

  const let_ = ctx.units
    .filter((u) => u.buildingId === mawaleh.id && !INCOME_TYPES.includes(u.type) && ctx.currentLease.has(u.id))
    .sort((a, b) => a.unitNumber.localeCompare(b.unitNumber))
  if (let_.length < 5) throw new Error("Mawaleh Residences needs five let flats for the sales story")
  const [forSale, underOffer, sold, withdrawn, held] = let_

  const askingFor = (unit: UnitRef, yieldPct: number) =>
    roundOmr((unit.marketRentBaisa / 1000) * 12 * (100 / yieldPct), 500)
  const bedsEn = (unit: UnitRef) => (unit.bedrooms === 1 ? "1-bedroom" : `${unit.bedrooms}-bedroom`)
  const bedsAr = (unit: UnitRef) => (unit.bedrooms === 1 ? "غرفة نوم واحدة" : `${unit.bedrooms} غرف نوم`)

  const specs: ListingSpec[] = [
    {
      key: "mawaleh-for-sale",
      unitId: forSale.id,
      status: "for_sale",
      askingOmr: askingFor(forSale, 6.8),
      agent: "layla",
      commission: 2,
      published: true,
      titleEn: `Tenanted ${bedsEn(forSale)} flat in Al Mawaleh South`,
      titleAr: `شقة مؤجّرة من ${bedsAr(forSale)} في المعبيلة الجنوبية`,
      descriptionEn:
        "Let on a twelve-month contract with post-dated cheques. Built in 2020 by Al Wafi; covered parking and a lift. The lease and its cheques pass to the buyer on completion.",
      descriptionAr:
        "مؤجّرة بعقد مدته اثنا عشر شهرًا بشيكات مؤجلة. بناها الوافي عام 2020، مع موقف مغطى ومصعد. ينتقل العقد وشيكاته إلى المشتري عند إتمام البيع.",
      listedDaysAgo: 26,
    },
    {
      key: "mawaleh-under-offer",
      unitId: underOffer.id,
      status: "under_offer",
      askingOmr: askingFor(underOffer, 6.6),
      agent: "anil",
      commission: 2,
      published: true,
      titleEn: `${bedsEn(underOffer)} flat in Al Mawaleh South, let until next year`,
      titleAr: `شقة من ${bedsAr(underOffer)} في المعبيلة الجنوبية، مؤجّرة حتى العام القادم`,
      descriptionEn: "A corner flat with two balconies, let to a long-standing tenant.",
      descriptionAr: "شقة على الزاوية مع شرفتين، مؤجّرة لمستأجر منذ سنوات.",
      listedDaysAgo: 30,
    },
    {
      key: "mawaleh-sold",
      unitId: sold.id,
      status: "sold",
      askingOmr: askingFor(sold, 6.9),
      agent: "layla",
      commission: 2,
      published: true,
      titleEn: `${bedsEn(sold)} investment flat in Al Mawaleh South`,
      titleAr: `شقة استثمارية من ${bedsAr(sold)} في المعبيلة الجنوبية`,
      descriptionEn: "Let, with the cheques for the year in hand.",
      descriptionAr: "مؤجّرة، وشيكات السنة متوفرة.",
      listedDaysAgo: 52,
    },
    {
      key: "mawaleh-withdrawn",
      unitId: withdrawn.id,
      status: "withdrawn",
      askingOmr: askingFor(withdrawn, 6.2),
      agent: "sultan",
      commission: 2,
      published: false,
      titleEn: `${bedsEn(withdrawn)} flat in Al Mawaleh South`,
      titleAr: `شقة من ${bedsAr(withdrawn)} في المعبيلة الجنوبية`,
      descriptionEn: "",
      descriptionAr: "",
      listedDaysAgo: 75,
      notes: "Owner decided to keep it and renew the lease.",
    },
  ]

  // The sale: Rashid Al Harthy bought it twelve days ago, found by Anil while
  // the listing was Layla's, so the commission splits between them.
  const soldOn = addDays(today, -12)
  const soldSpec = specs[2]
  const soldPrice = omrToBaisa(roundOmr(soldSpec.askingOmr * 0.97, 250))
  const buyerOwnerId = seedId("owner", orgId, "rashid-al-harthy")
  ctx.rows.owners.push({
    id: buyerOwnerId,
    org_id: orgId,
    name_en: "Rashid bin Hamed Al Harthy",
    name_ar: "راشد بن حامد الحارثي",
    phone: mobileNumber(rng),
    email: "rashid.al.harthy@mail.om",
    civil_id: `9${rng.int(1_000_000, 9_999_999)}`,
    cr_number: null,
    nationality: "Omani",
    bank_name: "Bank Muscat",
    bank_account: String(rng.int(1_000_000_00, 9_999_999_99)),
    iban: null,
    management_fee_percent: 5,
    portal_user_id: null,
    notes: "Bought a flat in Mawaleh Residences; the office manages it for him.",
    deleted_at: null,
    deleted_by: null,
    created_at: isoStamp(soldOn, 13, 0),
    updated_at: isoStamp(soldOn, 13, 0),
  })

  const rows = specs.map((spec) =>
    spec.status === "sold"
      ? listingRow(ctx, spec, {
          sold_price_baisa: soldPrice,
          sold_at: isoStamp(soldOn, 12, 30),
          buyer_owner_id: buyerOwnerId,
          closing_agent_user_id: staffId(ctx, "anil"),
          updated_at: isoStamp(soldOn, 12, 30),
        })
      : spec.status === "withdrawn"
        ? listingRow(ctx, spec, { updated_at: isoStamp(addDays(today, -40), 15, 0) })
        : listingRow(ctx, spec)
  )
  ctx.rows.unit_sale_listings.push(...rows)
  const [forSaleRow, underOfferRow, soldRow] = rows

  // The unit records the sale and passes to its buyer (0044, 0057): his from
  // the day of completion, with the tenancy and its cheques carrying on.
  const soldUnitRow = findRow(ctx.rows.units, sold.id)
  soldUnitRow.sold_at = isoStamp(soldOn, 12, 30)
  soldUnitRow.sold_price_baisa = soldPrice
  soldUnitRow.availability = "sold"
  ctx.rows.unit_owners.push({
    id: seedId("unit_owner", sold.id, buyerOwnerId),
    org_id: orgId,
    unit_id: sold.id,
    owner_id: buyerOwnerId,
    share_percent: 100,
    started_at: isoDate(soldOn),
    ended_at: null,
    sale_listing_id: soldRow.id,
    created_at: isoStamp(soldOn, 12, 30),
    updated_at: isoStamp(soldOn, 12, 30),
  })

  // The commission, split as complete_unit_sale books it: the listing share
  // rounded, the closing agent the remainder. The listing half is in.
  const total = Math.round((soldPrice * soldSpec.commission) / 100)
  const listingPart = Math.round((total * (soldSpec.share ?? 50)) / 100)
  ctx.rows.sale_commissions.push(
    {
      id: seedId("commission", String(soldRow.id), "listing"),
      org_id: orgId,
      listing_id: soldRow.id,
      agent_user_id: staffId(ctx, "layla"),
      role: "listing",
      share_percent: soldSpec.share ?? 50,
      amount_baisa: listingPart,
      status: "collected",
      collected_at: isoStamp(addDays(today, -5), 11, 0),
      created_at: isoStamp(soldOn, 12, 31),
      updated_at: isoStamp(addDays(today, -5), 11, 0),
    },
    {
      id: seedId("commission", String(soldRow.id), "closing"),
      org_id: orgId,
      listing_id: soldRow.id,
      agent_user_id: staffId(ctx, "anil"),
      role: "closing",
      share_percent: 100 - (soldSpec.share ?? 50),
      amount_baisa: total - listingPart,
      status: "pending",
      collected_at: null,
      created_at: isoStamp(soldOn, 12, 31),
      updated_at: isoStamp(soldOn, 12, 31),
    }
  )

  // Two offers on the flat under offer: one turned down, one accepted.
  const underOfferAsking = omrToBaisa(specs[1].askingOmr)
  ctx.rows.unit_sale_offers.push(
    {
      id: seedId("offer", String(underOfferRow.id), "rejected"),
      org_id: orgId,
      listing_id: underOfferRow.id,
      offer_amount_baisa: Math.round(underOfferAsking * 0.9 / 250_000) * 250_000,
      offered_at: isoDate(addDays(today, -9)),
      buyer_name: "Deepak Nair",
      buyer_phone: "+968 9412 3381",
      status: "rejected",
      notes: "Too far below the asking price for the owner.",
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(addDays(today, -9), 16, 0),
      updated_at: isoStamp(addDays(today, -8), 10, 0),
    },
    {
      id: seedId("offer", String(underOfferRow.id), "accepted"),
      org_id: orgId,
      listing_id: underOfferRow.id,
      offer_amount_baisa: Math.round(underOfferAsking * 0.98 / 250_000) * 250_000,
      offered_at: isoDate(addDays(today, -4)),
      buyer_name: "Zainab bint Ali Al Saadi",
      buyer_phone: "+968 9233 6104",
      status: "accepted",
      notes: "Deposit expected this week.",
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(addDays(today, -4), 17, 20),
      updated_at: isoStamp(addDays(today, -4), 18, 0),
    }
  )
  findRow(ctx.rows.units, underOffer.id).availability = "reserved"
  findRow(ctx.rows.units, held.id).availability = "reserved"

  return {
    mawaleh,
    units: { forSale, underOffer, sold, held },
    listings: { forSale: String(forSaleRow.id), underOffer: String(underOfferRow.id), sold: String(soldRow.id) },
    soldOn,
  }
}

const addDeveloper = (ctx: DemoContext, mawalehId: string): string => {
  const { today, orgId } = ctx
  const id = seedId("developer", orgId, "al-wafi-developments")
  const since = addDays(today, -90)
  ctx.rows.developers.push({
    id,
    org_id: orgId,
    name_en: "Al Wafi Developments LLC",
    name_ar: "شركة الوافي للتطوير العقاري ش.م.م",
    phone: "+968 2449 1180",
    email: "sales@alwafi-developments.example.om",
    show_prices: true,
    deleted_at: null,
    deleted_by: null,
    created_at: isoStamp(since, 10, 0),
    updated_at: isoStamp(since, 10, 0),
  })
  ctx.rows.developer_buildings.push({
    id: seedId("developer_building", id, mawalehId),
    org_id: orgId,
    developer_id: id,
    building_id: mawalehId,
    created_at: isoStamp(since, 10, 5),
    updated_at: isoStamp(since, 10, 5),
  })
  return id
}

type BuyerSpec = {
  key: string
  name: string
  phone: string
  purpose: "live" | "invest"
  wants: string[]
  areas: string[]
  minOmr?: number
  maxOmr?: number
  bedroomsMin?: number
  agent: StaffKey
  source: string
  status: "active" | "won" | "lost"
  daysAgo: number
  notes?: string
}

const BUYERS: BuyerSpec[] = [
  { key: "hilal", name: "Hilal bin Saif Al Battashi", phone: "+968 9921 4410", purpose: "live", wants: ["villa"], areas: ["Al Ansab", "Bausher"], minOmr: 150_000, maxOmr: 200_000, bedroomsMin: 4, agent: "sultan", source: "referral", status: "active", daysAgo: 40, notes: "Wants a pool; moving from Sohar in the summer." },
  { key: "priya", name: "Priya Menon", phone: "+968 9177 2093", purpose: "invest", wants: ["apartment"], areas: ["Al Mawaleh South"], maxOmr: 60_000, agent: "layla", source: "website", status: "active", daysAgo: 22 },
  { key: "majid", name: "Majid Al Hinai", phone: "+968 9560 8817", purpose: "live", wants: ["land"], areas: ["Barka"], maxOmr: 30_000, agent: "anil", source: "whatsapp", status: "active", daysAgo: 18, notes: "Building for his family; needs a corner plot." },
  { key: "qais", name: "Qais Al Wahaibi", phone: "+968 9348 7120", purpose: "invest", wants: ["farm"], areas: ["Nakhal", "Barka"], maxOmr: 120_000, agent: "layla", source: "website", status: "active", daysAgo: 1 },
  { key: "gulf-horizon", name: "Gulf Horizon Investments", phone: "+968 2412 5560", purpose: "invest", wants: ["building"], areas: ["Ruwi"], minOmr: 500_000, maxOmr: 800_000, agent: "sultan", source: "referral", status: "active", daysAgo: 35, notes: "Wants 7% or better, fully let." },
  { key: "zainab", name: "Zainab bint Ali Al Saadi", phone: "+968 9233 6104", purpose: "live", wants: ["apartment"], areas: ["Al Mawaleh South"], maxOmr: 55_000, bedroomsMin: 2, agent: "anil", source: "walk_in", status: "active", daysAgo: 14 },
  { key: "rashid", name: "Rashid bin Hamed Al Harthy", phone: "+968 9905 3318", purpose: "invest", wants: ["apartment"], areas: ["Al Mawaleh South"], maxOmr: 50_000, agent: "anil", source: "phone", status: "won", daysAgo: 60 },
  { key: "deepak", name: "Deepak Nair", phone: "+968 9412 3381", purpose: "live", wants: ["apartment"], areas: ["Al Mawaleh South"], maxOmr: 45_000, agent: "anil", source: "instagram", status: "lost", daysAgo: 25, notes: "Bought elsewhere." },
  { key: "amal", name: "Amal Al Busaidi", phone: "+968 9187 6642", purpose: "live", wants: ["villa", "apartment"], areas: ["Al Ansab", "Al Mawaleh South"], maxOmr: 90_000, bedroomsMin: 3, agent: "layla", source: "office", status: "active", daysAgo: 9 },
]

export const addSalesBook = (ctx: DemoContext): void => {
  const { today, orgId } = ctx
  const standalone = addStandaloneListings(ctx)
  const building = addBuildingSales(ctx)
  const developerId = addDeveloper(ctx, building.mawaleh.id)

  // ── the availability record (0059/0062) ──────────────────────────────────
  const logRow = (
    unitId: string,
    from: string,
    to: string,
    daysAgo: number,
    who: { kind: "office"; user: StaffKey } | { kind: "developer" } | { kind: "system" },
    note: string | null
  ): Row => ({
    id: seedId("availability", unitId, from, to, daysAgo),
    org_id: orgId,
    unit_id: unitId,
    from_status: from,
    to_status: to,
    changed_by: who.kind === "office" ? staffId(ctx, who.user) : null,
    changed_by_kind: who.kind,
    developer_id: who.kind === "developer" ? developerId : null,
    note,
    created_at: isoStamp(addDays(today, -daysAgo), 11, 15),
  })
  const soldDaysAgo = Math.round((today.getTime() - building.soldOn.getTime()) / 86_400_000)
  ctx.rows.unit_availability_log.push(
    logRow(building.units.sold.id, "available", "reserved", 20, { kind: "office", user: "anil" }, "Offer accepted, deposit paid"),
    logRow(building.units.sold.id, "reserved", "sold", soldDaysAgo, { kind: "system" }, null),
    logRow(building.units.underOffer.id, "available", "reserved", 4, { kind: "office", user: "anil" }, "Offer accepted"),
    logRow(building.units.held.id, "available", "reserved", 3, { kind: "developer" }, "Held for a family buyer of ours")
  )

  // ── the buyers and what the office did with each ─────────────────────────
  const buyerId = (key: string) => seedId("buyer", orgId, key)
  for (const b of BUYERS) {
    const since = addDays(today, -b.daysAgo)
    ctx.rows.buyers.push({
      id: buyerId(b.key),
      org_id: orgId,
      name: b.name,
      phone: b.phone,
      email: null,
      purpose: b.purpose,
      wants_types: b.wants,
      areas: b.areas,
      budget_min_baisa: b.minOmr ? omrToBaisa(b.minOmr) : null,
      budget_max_baisa: b.maxOmr ? omrToBaisa(b.maxOmr) : null,
      bedrooms_min: b.bedroomsMin ?? null,
      agent_user_id: staffId(ctx, b.agent),
      source: b.source,
      status: b.status,
      notes: b.notes ?? null,
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(since, 10, 0),
      updated_at: isoStamp(addDays(today, -Math.min(b.daysAgo, 2)), 10, 0),
    })
  }

  const activity = (
    key: string,
    buyer: string,
    kind: string,
    daysAgo: number,
    by: StaffKey | null,
    body: string | null,
    listingId: string | null,
    outcome: string | null = null
  ) =>
    ctx.rows.buyer_activities.push({
      id: seedId("buyer_activity", orgId, buyer, key),
      org_id: orgId,
      buyer_id: buyerId(buyer),
      kind,
      listing_id: listingId,
      body,
      outcome,
      occurred_at: isoStamp(addDays(today, -daysAgo), 10 + (daysAgo % 7), 20),
      created_by: by ? staffId(ctx, by) : null,
      created_at: isoStamp(addDays(today, -daysAgo), 10 + (daysAgo % 7), 20),
    })

  const villa = standalone.get("villa-ansab")?.listingId ?? null
  const plot = standalone.get("plot-barka")?.listingId ?? null
  const farm = standalone.get("farm-nakhal")?.listingId ?? null
  const ruwi = standalone.get("building-ruwi")?.listingId ?? null

  activity("call-1", "hilal", "call", 33, "sultan", "Prefers Al Ansab; needs to move by July.", null)
  activity("shown-1", "hilal", "shown", 30, "sultan", null, villa)
  activity("viewing-1", "hilal", "viewing", 27, "sultan", "Viewed with his wife. Liked the pool, asked about the roof terrace.", villa, "interested")
  activity("shown-1", "priya", "shown", 20, "layla", null, building.listings.forSale)
  activity("call-1", "priya", "call", 18, "layla", "Asked for the tenancy end date and the cheque schedule.", building.listings.forSale, "follow_up")
  activity("shown-1", "majid", "shown", 15, "anil", null, plot)
  activity("viewing-1", "majid", "viewing", 11, "anil", "Walked the plot; checking the kroki with his engineer.", plot, "interested")
  activity("enquiry-1", "qais", "enquiry", 1, null, "Is the falaj share included in the price?", farm)
  activity("shown-1", "gulf-horizon", "shown", 31, "sultan", null, ruwi)
  activity("call-1", "gulf-horizon", "call", 24, "sultan", "Wants the rent roll and the tenancy contracts before a viewing.", ruwi, "follow_up")
  activity("viewing-1", "zainab", "viewing", 8, "anil", "Second viewing with her brother.", building.listings.underOffer, "interested")
  activity("offer-1", "zainab", "offer", 4, "anil", "Offered 98% of the asking price; the owner accepted.", building.listings.underOffer, "offer_made")
  activity("viewing-1", "rashid", "viewing", 30, "anil", "Liked the yield; asked for the cheque copies.", building.listings.sold, "interested")
  activity("offer-1", "rashid", "offer", 19, "anil", "Offer at 97% accepted by the owner.", building.listings.sold, "offer_made")
  activity("outcome-1", "rashid", "outcome", 12, "anil", "Completed. Tenancy and cheques transferred.", building.listings.sold, "bought")
  activity("viewing-1", "deepak", "viewing", 12, "anil", null, building.listings.underOffer)
  activity("offer-1", "deepak", "offer", 9, "anil", "Offered 90%; declined by the owner.", building.listings.underOffer, "offer_made")
  activity("outcome-1", "deepak", "outcome", 6, "anil", "Bought elsewhere.", null, "not_interested")
  activity("note-1", "amal", "note", 9, "layla", "Nothing fits yet: wants three bedrooms under 90,000.", null)

  // ── what reached the bell ─────────────────────────────────────────────────
  notify(ctx, [staffId(ctx, "layla")], {
    key: "enquiry:qais",
    type: "listing_enquiry",
    titleEn: "New enquiry: Working date farm with falaj rights in Nakhal",
    titleAr: "استفسار جديد: مزرعة نخيل منتجة بحصة في الفلج في نخل",
    bodyEn: "Qais Al Wahaibi · +968 9348 7120",
    bodyAr: "Qais Al Wahaibi · +968 9348 7120",
    entityType: "buyer",
    entityId: buyerId("qais"),
    dedupeKey: null,
    daysAgo: 1,
  })
  notify(ctx, [staffId(ctx, "sultan"), staffId(ctx, "anil")], {
    key: `developer:${building.units.held.id}`,
    type: "availability_changed",
    titleEn: `Developer marked ${building.units.held.unitNumber} reserved`,
    titleAr: `المطوّر غيّر حالة ${building.units.held.unitNumber} إلى محجوزة`,
    bodyEn: "Held for a family buyer of ours",
    bodyAr: "Held for a family buyer of ours",
    entityType: "unit",
    entityId: building.units.held.id,
    dedupeKey: null,
    daysAgo: 3,
    read: true,
  })
}

/**
 * The writer fills a key some rows lack with NULL on every other row of the
 * table, so a column that is NOT NULL with a database default has to be
 * spelled out on all of them once any row names it.
 */
export const fillColumnDefaults = (ctx: DemoContext): void => {
  const defaults: Partial<Record<keyof DemoContext["rows"], Record<string, unknown>>> = {
    units: { attributes: {}, availability: "available" },
    buildings: { kind: "building", sale_enabled: false },
    expenses: { recurrence: "none" },
  }
  for (const [table, values] of Object.entries(defaults)) {
    for (const row of ctx.rows[table as keyof DemoContext["rows"]]) {
      for (const [column, value] of Object.entries(values ?? {})) {
        if (row[column] === undefined) row[column] = value
      }
    }
  }

  // The bill counts active units (0051/0056): not income sources, not archived.
  const active = ctx.rows.units.filter(
    (u) => !INCOME_TYPES.includes(String(u.type)) && !u.archived_at && !u.deleted_at
  ).length
  for (const org of ctx.rows.organizations) org.billed_units = active
  for (const product of ctx.rows.org_products) product.billed_quantity = active
}
