import type { SupabaseClient } from "@supabase/supabase-js"

import { resolveBrandTheme } from "@/components/theme/contrast"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Everything the owner statement PDF prints (§8.9, §8.15 headline artifact),
 * read from the share-adjusted, period-correct owner_portal_* views (0007) and
 * nothing else. §9's unforgiving rule — every figure a landlord sees is their
 * share, and a statement for a past period uses the shares that were in force
 * DURING that period — is entirely the views' doing: each money view re-joins
 * building_owners on the row's own date (received_at, due_date, expense_date),
 * so this module does NO share arithmetic and NO date-to-share lookup. It reads
 * the already-adjusted `share_*_baisa` columns, filters them to the period, and
 * groups them. The only arithmetic here is the management fee (a percent of what
 * was collected) and the subtraction that yields net payable, both of which are
 * office accounting on top of figures the view already made the owner's own.
 *
 * Access is the caller's own RLS: the session client belongs to the signed-in
 * owner (or a property manager producing the statement office-side), and
 * app.can_read_owner_scope inside every view returns only rows that caller may
 * read. A foreign building_id passed to a per-building statement therefore
 * yields zero rows rather than another owner's money — closed, not open.
 */

/** Net payable to the owner = collected − owner-billable expenses − management
 *  fee. Expenses the office marked billable to the tenant or to itself are shown
 *  for transparency but never deducted from what the owner is owed. */

export type OwnerStatementBranding = {
  nameEn: string
  nameAr: string
  /** Brand fill for the headline band and rules, fitted to >= 3:1 on paper. */
  primaryColor: string
  /** Readable ink for text sitting ON the brand fill (never assume white, §6). */
  primaryForeground: string
  /** The brand as legible text/figures on the white page. */
  ink: string
  crNumber: string | null
  vatNumber: string | null
  phone: string | null
  email: string | null
  address: string | null
  logoDataUrl: string | null
}

/** One building's contribution to the statement, already share-adjusted. */
export type StatementBuildingLine = {
  buildingId: string
  nameEn: string
  nameAr: string | null
  sharePercent: number
  managementFeePercent: number
  collectedBaisa: number
  outstandingBaisa: number
  /** Owner-billable expenses (deducted from net). */
  ownerExpensesBaisa: number
  /** Expenses billed to the tenant or office (shown, not deducted). */
  otherExpensesBaisa: number
  managementFeeBaisa: number
  netBaisa: number
}

export type StatementIncomeRow = {
  date: string
  buildingNameEn: string
  buildingNameAr: string | null
  unitNumber: string | null
  /** The unit's type, so income from a billboard or a parking space can say so (0057). */
  unitType: string | null
  receiptNumber: string | null
  method: string
  shareBaisa: number
}

export type StatementExpenseRow = {
  date: string
  buildingNameEn: string
  buildingNameAr: string | null
  unitNumber: string | null
  category: string
  vendor: string | null
  billableToOwner: boolean
  shareBaisa: number
}

export type StatementOutstandingRow = {
  dueDate: string
  buildingNameEn: string
  buildingNameAr: string | null
  unitNumber: string | null
  outstandingBaisa: number
}

export type OwnerStatementTotals = {
  collectedBaisa: number
  outstandingBaisa: number
  ownerExpensesBaisa: number
  otherExpensesBaisa: number
  managementFeeBaisa: number
  netBaisa: number
}

export type OwnerStatementData = {
  ownerNameEn: string
  ownerNameAr: string | null
  periodStart: string
  periodEnd: string
  /** "combined" across the owner's whole portfolio, or one building. */
  scope: "combined" | "building"
  /** The building's name when scope is "building", for the title line. */
  buildingNameEn: string | null
  buildingNameAr: string | null
  /** The single fee rate to print in the summary line, or null when the
   *  statement spans buildings with differing rates and no one rate is honest
   *  (the by-building table is then the source of truth). */
  managementFeePercent: number | null
  lines: StatementBuildingLine[]
  income: StatementIncomeRow[]
  expenses: StatementExpenseRow[]
  outstanding: StatementOutstandingRow[]
  totals: OwnerStatementTotals
}

type BuildingRow = {
  building_id: string
  building_name_en: string
  building_name_ar: string | null
  share_percent: number | string
  management_fee_percent: number | string
}

type IncomeRow = {
  building_id: string
  building_name_en: string
  building_name_ar: string | null
  unit_number: string | null
  unit_type: string | null
  received_at: string
  receipt_number: string | null
  method: string
  share_amount_baisa: number | string
}

type ChargeRow = {
  building_id: string
  building_name_en: string
  building_name_ar: string | null
  unit_number: string | null
  due_date: string
  share_outstanding_baisa: number | string
}

type ExpenseRow = {
  building_id: string
  building_name_en: string
  building_name_ar: string | null
  unit_number: string | null
  expense_date: string
  category: string
  vendor: string | null
  billable_to_owner: boolean
  share_amount_baisa: number | string
}

type OrgRow = {
  name_en: string
  name_ar: string
  primary_color: string | null
  cr_number: string | null
  vat_number: string | null
  phone: string | null
  email: string | null
  address: string | null
  logo_url: string | null
}

const num = (v: number | string | null | undefined): number => {
  if (v === null || v === undefined) return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** The day after the period's last day, so a timestamptz column can be filtered
 *  with a half-open [start, endExclusive) range that catches the whole final day
 *  regardless of the time of day a payment was received. */
const dayAfter = (isoDate: string): string => {
  const d = new Date(`${isoDate}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/**
 * Fetch the office logo as a data: URL so react-pdf embeds the bytes rather than
 * reaching the network at render time. Any failure degrades to null and the
 * letterhead falls back to the office name. Same policy as the receipt PDF.
 */
const fetchLogo = async (url: string | null): Promise<string | null> => {
  if (!url) return null
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 4000)
    const res = await fetch(url, { signal: controller.signal })
    clearTimeout(timer)
    if (!res.ok) return null
    const type = (res.headers.get("content-type") ?? "").toLowerCase()
    const mime = type.includes("png")
      ? "image/png"
      : type.includes("jpeg") || type.includes("jpg")
        ? "image/jpeg"
        : null
    if (!mime) return null
    const bytes = Buffer.from(await res.arrayBuffer())
    if (bytes.byteLength > 2_000_000) return null
    return `data:${mime};base64,${bytes.toString("base64")}`
  } catch {
    return null
  }
}

const ORG_COLUMNS =
  "name_en, name_ar, primary_color, cr_number, vat_number, phone, email, address, logo_url"

export type OwnerStatementRequest = {
  ownerId: string
  orgId: string
  /** null = combined across the whole portfolio. */
  buildingId: string | null
  /** Inclusive period bounds, YYYY-MM-DD. */
  from: string
  to: string
}

/**
 * Load one owner statement, or null when the owner holds no building in scope
 * (an unknown or foreign building id resolves to zero rows under the caller's
 * RLS, which is indistinguishable from "you own nothing here" and correctly
 * refuses to render a statement for it).
 */
export const loadOwnerStatementData = async (
  supabase: SupabaseClient,
  req: OwnerStatementRequest
): Promise<{ data: OwnerStatementData; branding: OwnerStatementBranding } | null> => {
  const { ownerId, orgId, buildingId, from, to } = req
  const toExclusive = dayAfter(to)

  // The buildings in scope give the share, the fee rate and the display names,
  // and — for a combined statement — the set of buildings to roll up. A per
  // building request narrows to one. owner_id is filtered explicitly as well as
  // by RLS so an office manager producing a statement names the owner rather
  // than reading every owner they can see.
  let buildingsQuery = supabase
    .from("owner_portal_buildings")
    .select(
      "building_id, building_name_en, building_name_ar, share_percent, management_fee_percent"
    )
    .eq("owner_id", ownerId)
  if (buildingId) buildingsQuery = buildingsQuery.eq("building_id", buildingId)

  const { data: buildingData, error: buildingErr } = await buildingsQuery
  if (buildingErr) {
    console.error("[owner-statement]", buildingErr.message)
    return null
  }
  const buildingRows = (buildingData ?? []) as BuildingRow[]
  // buildingRows is TODAY's holdings only: owner_portal_buildings filters
  // ended_at is null (0007), so a building the owner held DURING the period but
  // has since SOLD is absent here even though the money views still return its
  // period-correct rows. It is therefore the seed for the scope, never the whole
  // of it — the real scope is the UNION of today's holdings and the buildings the
  // period's own rows name, assembled below. Do NOT early-return on an empty
  // buildingRows: a fully-departed owner can still have a past period to state;
  // "nothing at all" is caught after the period rows are in (lineById empty).

  // Income, outstanding and expenses for the period. Every amount read here is
  // already the owner's share for the share that applied on the row's own date.
  const incomeSelect =
    "building_id, building_name_en, building_name_ar, unit_number, unit_type, received_at, " +
    "receipt_number, method, share_amount_baisa"
  const chargeSelect =
    "building_id, building_name_en, building_name_ar, unit_number, due_date, " +
    "share_outstanding_baisa"
  const expenseSelect =
    "building_id, building_name_en, building_name_ar, unit_number, expense_date, " +
    "category, vendor, billable_to_owner, share_amount_baisa"

  const incomeQuery = () => {
    let q = supabase
      .from("owner_portal_income")
      .select(incomeSelect)
      .eq("owner_id", ownerId)
      .gte("received_at", from)
      .lt("received_at", toExclusive)
      .order("received_at", { ascending: true })
    if (buildingId) q = q.eq("building_id", buildingId)
    return q
  }
  const chargeQuery = () => {
    let q = supabase
      .from("owner_portal_rent_charges")
      .select(chargeSelect)
      .eq("owner_id", ownerId)
      .gte("due_date", from)
      .lte("due_date", to)
      .order("due_date", { ascending: true })
    if (buildingId) q = q.eq("building_id", buildingId)
    return q
  }
  const expenseQuery = () => {
    let q = supabase
      .from("owner_portal_expenses")
      .select(expenseSelect)
      .eq("owner_id", ownerId)
      .gte("expense_date", from)
      .lte("expense_date", to)
      .order("expense_date", { ascending: true })
    if (buildingId) q = q.eq("building_id", buildingId)
    return q
  }

  // The office branding for the letterhead is read with the service-role admin
  // client, not the caller's session: a signed-in LANDLORD has no read policy on
  // organizations (their org name and logo reach the portal chrome through the
  // host-resolved context, not a table grant), so an owner-session read here
  // would return nothing and the headline artifact would lose the office brand
  // it must wear (§6). The org id is the resolved owner's own (owner.orgId from
  // the auth resolver), never client input, so this reads only the caller's own
  // office. This mirrors org-lookup.ts, which resolves branding the same way.
  const admin = createAdminClient()

  const [incomeRes, chargeRes, expenseRes, orgRes, ownerRes] = await Promise.all([
    incomeQuery(),
    chargeQuery(),
    expenseQuery(),
    admin.from("organizations").select(ORG_COLUMNS).eq("id", orgId).maybeSingle(),
    // The owner's display name and fee rate, under the caller's own RLS. The fee
    // is an OWNER-level rate (owner_portal_buildings.management_fee_percent is
    // owners.management_fee_percent), read here so a since-sold building — absent
    // from today's holdings — still has the correct rate to apply to its share.
    supabase
      .from("owners")
      .select("name_en, name_ar, management_fee_percent")
      .eq("id", ownerId)
      .maybeSingle(),
  ])

  const incomeRows = (incomeRes.data ?? []) as unknown as IncomeRow[]
  const chargeRows = (chargeRes.data ?? []) as unknown as ChargeRow[]
  const expenseRows = (expenseRes.data ?? []) as unknown as ExpenseRow[]
  const org = (orgRes.data as OrgRow | null) ?? null
  const owner =
    (ownerRes.data as {
      name_en: string
      name_ar: string | null
      management_fee_percent: number | string | null
    } | null) ?? null
  const data = assembleOwnerStatement(
    { buildings: buildingRows, income: incomeRows, charges: chargeRows, expenses: expenseRows, owner },
    { buildingId, from, to }
  )
  if (!data) return null

  const branding = await buildStatementBranding(org)
  return { data, branding }
}

/**
 * The office letterhead half of the statement, split out so the public
 * shared-view path (0023, §8.15) can build the same branding from an org row it
 * read under the service role. Same policy as the receipt PDF: the logo is
 * embedded as a data: URL and a pale brand is fitted to WCAG before it paints a
 * figure a landlord must read (§6).
 */
export const buildStatementBranding = async (
  org: OrgRow | null
): Promise<OwnerStatementBranding> => {
  const logoDataUrl = await fetchLogo(org?.logo_url ?? null)
  const theme = resolveBrandTheme(org?.primary_color ?? null, null, "light")
  return {
    nameEn: org?.name_en ?? "",
    nameAr: org?.name_ar ?? "",
    primaryColor: theme.primary,
    primaryForeground: theme.primaryForeground,
    ink: theme.ink,
    crNumber: org?.cr_number ?? null,
    vatNumber: org?.vat_number ?? null,
    phone: org?.phone ?? null,
    email: org?.email ?? null,
    address: org?.address ?? null,
    logoDataUrl,
  }
}

/** The raw view rows an owner statement is assembled from, whichever client read
 *  them. The public shared view (0023) reads them through a definer function
 *  scoped to the token's owner; the office and portal read them under the
 *  caller's own RLS. Either way the §9 share arithmetic already happened in the
 *  views, and this assembler does only the office accounting on top. */
export type OwnerStatementRawRows = {
  buildings: BuildingRow[]
  income: IncomeRow[]
  charges: ChargeRow[]
  expenses: ExpenseRow[]
  owner: { name_en: string; name_ar: string | null; management_fee_percent: number | string | null } | null
}

/**
 * The §9 statement, assembled from already-share-adjusted rows. Pure: no I/O, no
 * session, no share or date-to-share arithmetic (the views did that). It groups
 * by building, applies the management fee and the net-payable subtraction, and
 * returns null when there is nothing in scope to state — an unknown or foreign
 * building, or an owner with no activity in the period. The single source of
 * truth for the statement's shape, shared by loadOwnerStatementData and the
 * public shared view.
 */
export const assembleOwnerStatement = (
  rows: OwnerStatementRawRows,
  req: { buildingId: string | null; from: string; to: string }
): OwnerStatementData | null => {
  const { buildings: buildingRows, income: incomeRows, charges: chargeRows, expenses: expenseRows, owner } = rows
  const { buildingId, from, to } = req
  const ownerFeePercent = num(owner?.management_fee_percent)

  // Per-building accumulation. Seed one line per owned building so a building
  // with activity but, say, no collection this period still appears at zero
  // rather than vanishing from the statement.
  const lineById = new Map<string, StatementBuildingLine>()
  for (const b of buildingRows) {
    lineById.set(b.building_id, {
      buildingId: b.building_id,
      nameEn: b.building_name_en,
      nameAr: b.building_name_ar,
      sharePercent: num(b.share_percent),
      managementFeePercent: num(b.management_fee_percent),
      collectedBaisa: 0,
      outstandingBaisa: 0,
      ownerExpensesBaisa: 0,
      otherExpensesBaisa: 0,
      managementFeeBaisa: 0,
      netBaisa: 0,
    })
  }

  // A building the period's rows name but today's holdings do not (the owner has
  // since sold it): create its line from the row itself. The view carries the
  // building's own name and id, and the share is already applied to every amount,
  // so the fee is the only figure needing a rate — the owner-level one. This is
  // what keeps a since-sold building's period-correct income/expenses in the
  // statement instead of being silently discarded.
  const ensureLine = (
    buildingId: string,
    nameEn: string,
    nameAr: string | null
  ): StatementBuildingLine => {
    const existing = lineById.get(buildingId)
    if (existing) return existing
    const line: StatementBuildingLine = {
      buildingId,
      nameEn,
      nameAr,
      // A sold building carries no current share to display; its amounts are
      // already the owner's own, so the raw share is not shown for it.
      sharePercent: 0,
      managementFeePercent: ownerFeePercent,
      collectedBaisa: 0,
      outstandingBaisa: 0,
      ownerExpensesBaisa: 0,
      otherExpensesBaisa: 0,
      managementFeeBaisa: 0,
      netBaisa: 0,
    }
    lineById.set(buildingId, line)
    return line
  }

  const income: StatementIncomeRow[] = []
  for (const r of incomeRows) {
    const line = ensureLine(r.building_id, r.building_name_en, r.building_name_ar)
    line.collectedBaisa += num(r.share_amount_baisa)
    income.push({
      date: r.received_at,
      buildingNameEn: r.building_name_en,
      buildingNameAr: r.building_name_ar,
      unitNumber: r.unit_number,
      unitType: r.unit_type ?? null,
      receiptNumber: r.receipt_number,
      method: r.method,
      shareBaisa: num(r.share_amount_baisa),
    })
  }

  const outstanding: StatementOutstandingRow[] = []
  for (const r of chargeRows) {
    const amt = num(r.share_outstanding_baisa)
    const line = ensureLine(r.building_id, r.building_name_en, r.building_name_ar)
    line.outstandingBaisa += amt
    if (amt > 0) {
      outstanding.push({
        dueDate: r.due_date,
        buildingNameEn: r.building_name_en,
        buildingNameAr: r.building_name_ar,
        unitNumber: r.unit_number,
        outstandingBaisa: amt,
      })
    }
  }

  const expenses: StatementExpenseRow[] = []
  for (const r of expenseRows) {
    const amt = num(r.share_amount_baisa)
    const line = ensureLine(r.building_id, r.building_name_en, r.building_name_ar)
    if (r.billable_to_owner) line.ownerExpensesBaisa += amt
    else line.otherExpensesBaisa += amt
    expenses.push({
      date: r.expense_date,
      buildingNameEn: r.building_name_en,
      buildingNameAr: r.building_name_ar,
      unitNumber: r.unit_number,
      category: r.category,
      vendor: r.vendor,
      billableToOwner: r.billable_to_owner,
      shareBaisa: amt,
    })
  }

  // Nothing held today and no row anywhere in the period: an unknown or foreign
  // building, or an owner with no activity to state. Refuse to render, exactly as
  // the empty-holdings case used to (a per-building request for a building the
  // caller cannot read resolves to zero rows and a 404).
  if (lineById.size === 0) return null

  // Management fee and net, per building, so the line items sum exactly to the
  // totals (each fee is rounded once, here, not re-rounded from a grand total).
  const lines = [...lineById.values()]
  for (const line of lines) {
    line.managementFeeBaisa = Math.round(
      (line.collectedBaisa * line.managementFeePercent) / 100
    )
    line.netBaisa = line.collectedBaisa - line.ownerExpensesBaisa - line.managementFeeBaisa
  }
  // Primary building first, then largest net, so the statement leads with the
  // building that matters most to the owner.
  lines.sort((a, b) => b.netBaisa - a.netBaisa)

  const totals: OwnerStatementTotals = lines.reduce<OwnerStatementTotals>(
    (acc, line) => ({
      collectedBaisa: acc.collectedBaisa + line.collectedBaisa,
      outstandingBaisa: acc.outstandingBaisa + line.outstandingBaisa,
      ownerExpensesBaisa: acc.ownerExpensesBaisa + line.ownerExpensesBaisa,
      otherExpensesBaisa: acc.otherExpensesBaisa + line.otherExpensesBaisa,
      managementFeeBaisa: acc.managementFeeBaisa + line.managementFeeBaisa,
      netBaisa: acc.netBaisa + line.netBaisa,
    }),
    {
      collectedBaisa: 0,
      outstandingBaisa: 0,
      ownerExpensesBaisa: 0,
      otherExpensesBaisa: 0,
      managementFeeBaisa: 0,
      netBaisa: 0,
    }
  )

  // The building title for a single-building statement comes from its line (which
  // may be a since-sold building present only in the period rows), not from
  // today's holdings, so a statement for a sold building still names it.
  const single = buildingId ? (lineById.get(buildingId) ?? null) : null

  // The summary line prints "less management fee (X%)". That single rate is only
  // honest when every building charged the same one; when the statement spans
  // buildings with differing rates the by-building table stays the source of
  // truth and the summary omits the percent (null) rather than pick one at
  // random. Rates are compared only where a fee was actually taken (collected >
  // 0), since a building with no collection contributes no fee whatever its rate.
  const chargedRates = new Set(
    lines.filter((l) => l.collectedBaisa > 0).map((l) => l.managementFeePercent)
  )
  const summaryFeePercent =
    chargedRates.size > 1 ? null : chargedRates.size === 1 ? [...chargedRates][0] : ownerFeePercent

  return {
    ownerNameEn: owner?.name_en ?? "",
    ownerNameAr: owner?.name_ar ?? null,
    periodStart: from,
    periodEnd: to,
    scope: buildingId ? "building" : "combined",
    buildingNameEn: single?.nameEn ?? null,
    buildingNameAr: single?.nameAr ?? null,
    managementFeePercent: summaryFeePercent,
    lines,
    income,
    expenses,
    outstanding,
    totals,
  }
}
