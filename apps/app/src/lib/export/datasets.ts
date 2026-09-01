import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

// The one canonical "open" set (0015): the maintenance list's ?status=active
// resolves to it, so its export must resolve to exactly the same rows.
import { ACTIVE_STATUSES } from "@/components/property/maintenance/schema"
import type { Sheet } from "@/lib/xlsx/build"

import type { ExportEntity, ExportView } from "./entities"

/**
 * Every export runs under the caller's session, so RLS decides which rows and
 * which columns come back, a manager reads civil_id and bank details through
 * the gated views, and the plain xlsx simply carries whatever the reader is
 * entitled to. Exports are manager+ only, gated in the UI and again by these
 * views underneath. The entity list lives in ./entities so a page can name it
 * without importing SheetJS.
 */
export type { ExportEntity }

type Row = Record<string, unknown>

type Column = {
  /** Header text, already resolved to the reader's language. */
  label: string
  value: (row: Row) => string | number | null
}

export type EntityText = {
  /** Column header for a key. Shared keys reuse the import field labels. */
  col: (key: string) => string
  yes: string
  no: string
  /** A date printed the way the list tables print it (formatDate, the reader's
   *  locale), so the file reads like the screen it came from (§8.10). */
  date: (value: unknown) => string | null
}

const baisaToOmr = (v: unknown): number | null =>
  v === null || v === undefined ? null : Number(v) / 1000

const bool = (v: unknown, text: EntityText) => (v ? text.yes : text.no)

const str = (v: unknown): string | null =>
  v === null || v === undefined ? null : String(v)

/**
 * Merge a base-table select with the gated sensitive/internal views by id. A
 * staff caller gets nothing from the manager-gated views, but exports are
 * manager+ so those columns are populated; the merge tolerates a missing side.
 */
const indexById = (rows: Row[] | null): Map<string, Row> => {
  const map = new Map<string, Row>()
  for (const r of rows ?? []) map.set(r.id as string, r)
  return map
}

const buildSheet = (name: string, columns: Column[], rows: Row[]): Sheet => ({
  name,
  rows: [columns.map((c) => c.label), ...rows.map((r) => columns.map((c) => c.value(r)))],
  widths: columns.map(() => 20),
})

export const exportEntitySheet = async (
  entity: ExportEntity,
  supabase: SupabaseClient,
  sheetName: string,
  text: EntityText,
  view: ExportView = {}
): Promise<Sheet> => {
  const c = (key: string) => text.col(key)
  const asc = view.dir !== "desc"

  if (entity === "buildings") {
    // name/units order in SQL; occupancy has no column, so it falls back to name.
    const col = view.sort === "units" ? "total_units" : "name_en"
    const [{ data: base }, { data: internal }] = await Promise.all([
      supabase
        .from("buildings")
        .select(
          "id, name_en, name_ar, address_en, address_ar, area, governorate, latitude, longitude, year_built, total_units, vacant_units"
        )
        .is("deleted_at", null)
        .order(col, { ascending: asc }),
      supabase.from("buildings_internal").select("id, notes, municipality_number, plot_number"),
    ])
    const extra = indexById(internal as Row[] | null)
    const rows = (base as Row[] | null ?? []).map((b) => ({ ...b, ...extra.get(b.id as string) }))
    const columns: Column[] = [
      { label: c("name_en"), value: (r) => str(r.name_en) },
      { label: c("name_ar"), value: (r) => str(r.name_ar) },
      { label: c("address_en"), value: (r) => str(r.address_en) },
      { label: c("address_ar"), value: (r) => str(r.address_ar) },
      { label: c("area"), value: (r) => str(r.area) },
      { label: c("governorate"), value: (r) => str(r.governorate) },
      { label: c("municipality_number"), value: (r) => str(r.municipality_number) },
      { label: c("plot_number"), value: (r) => str(r.plot_number) },
      { label: c("latitude"), value: (r) => str(r.latitude) },
      { label: c("longitude"), value: (r) => str(r.longitude) },
      { label: c("year_built"), value: (r) => str(r.year_built) },
      { label: c("total_units"), value: (r) => (r.total_units as number) ?? null },
      { label: c("vacant_units"), value: (r) => (r.vacant_units as number) ?? null },
      { label: c("notes"), value: (r) => str(r.notes) },
    ]
    return buildSheet(sheetName, columns, rows)
  }

  if (entity === "units") {
    // The units list filters by building and status; the export carries the same
    // rows the office is looking at (§8.10). Order matches the list's grouping.
    let unitsQuery = supabase
      .from("units")
      .select(
        "id, building_id, unit_number, floor, type, bedrooms, bathrooms, area_sqm, furnished, status, market_rent_baisa, vacant_since"
      )
      .is("deleted_at", null)
    if (view.building) unitsQuery = unitsQuery.eq("building_id", view.building)
    if (view.status) unitsQuery = unitsQuery.eq("status", view.status)
    const [{ data: base }, { data: internal }, { data: buildings }] = await Promise.all([
      unitsQuery
        .order("building_id")
        .order("floor", { ascending: true, nullsFirst: true })
        .order("unit_number"),
      supabase.from("units_internal").select("id, notes, electricity_account, water_account"),
      supabase.from("buildings").select("id, name_en").is("deleted_at", null),
    ])
    const extra = indexById(internal as Row[] | null)
    const names = new Map((buildings as Row[] | null ?? []).map((b) => [b.id as string, b.name_en as string]))
    const rows = (base as Row[] | null ?? []).map((u) => ({ ...u, ...extra.get(u.id as string) }))
    const columns: Column[] = [
      { label: c("building"), value: (r) => names.get(r.building_id as string) ?? null },
      { label: c("unit_number"), value: (r) => str(r.unit_number) },
      { label: c("floor"), value: (r) => (r.floor as number) ?? null },
      { label: c("type"), value: (r) => str(r.type) },
      { label: c("bedrooms"), value: (r) => (r.bedrooms as number) ?? null },
      { label: c("bathrooms"), value: (r) => (r.bathrooms as number) ?? null },
      { label: c("area_sqm"), value: (r) => str(r.area_sqm) },
      { label: c("furnished"), value: (r) => bool(r.furnished, text) },
      { label: c("status"), value: (r) => str(r.status) },
      { label: c("market_rent"), value: (r) => baisaToOmr(r.market_rent_baisa) },
      { label: c("electricity_account"), value: (r) => str(r.electricity_account) },
      { label: c("water_account"), value: (r) => str(r.water_account) },
      { label: c("vacant_since"), value: (r) => str(r.vacant_since) },
      { label: c("notes"), value: (r) => str(r.notes) },
    ]
    return buildSheet(sheetName, columns, rows)
  }

  if (entity === "owners") {
    const [{ data: base }, { data: sensitive }, { data: internal }] = await Promise.all([
      supabase
        .from("owners")
        .select("id, name_en, name_ar, phone, email, cr_number, nationality, bank_name, management_fee_percent")
        .is("deleted_at", null)
        // name/fee order in SQL; the building-count sort falls back to name.
        .order(view.sort === "fee" ? "management_fee_percent" : "name_en", { ascending: asc }),
      supabase.from("owners_sensitive").select("id, civil_id, bank_account, iban"),
      supabase.from("owners_internal").select("id, notes"),
    ])
    const sens = indexById(sensitive as Row[] | null)
    const note = indexById(internal as Row[] | null)
    const rows = (base as Row[] | null ?? []).map((o) => ({
      ...o,
      ...sens.get(o.id as string),
      ...note.get(o.id as string),
    }))
    const columns: Column[] = [
      { label: c("name_en"), value: (r) => str(r.name_en) },
      { label: c("name_ar"), value: (r) => str(r.name_ar) },
      { label: c("phone"), value: (r) => str(r.phone) },
      { label: c("email"), value: (r) => str(r.email) },
      { label: c("civil_id"), value: (r) => str(r.civil_id) },
      { label: c("cr_number"), value: (r) => str(r.cr_number) },
      { label: c("nationality"), value: (r) => str(r.nationality) },
      { label: c("bank_name"), value: (r) => str(r.bank_name) },
      { label: c("bank_account"), value: (r) => str(r.bank_account) },
      { label: c("iban"), value: (r) => str(r.iban) },
      { label: c("management_fee_percent"), value: (r) => str(r.management_fee_percent) },
      { label: c("notes"), value: (r) => str(r.notes) },
    ]
    return buildSheet(sheetName, columns, rows)
  }

  if (entity === "tenants") {
    const [{ data: base }, { data: sensitive }, { data: internal }] = await Promise.all([
      supabase
        .from("tenants")
        .select(
          "id, name_en, name_ar, phone, email, nationality, employer, employer_phone, emergency_contact_name, emergency_contact_phone"
        )
        .is("deleted_at", null)
        .order("name_en", { ascending: asc }),
      supabase.from("tenants_sensitive").select("id, civil_id, passport_number"),
      supabase.from("tenants_internal").select("id, notes"),
    ])
    const sens = indexById(sensitive as Row[] | null)
    const note = indexById(internal as Row[] | null)
    const rows = (base as Row[] | null ?? []).map((tn) => ({
      ...tn,
      ...sens.get(tn.id as string),
      ...note.get(tn.id as string),
    }))
    const columns: Column[] = [
      { label: c("name_en"), value: (r) => str(r.name_en) },
      { label: c("name_ar"), value: (r) => str(r.name_ar) },
      { label: c("phone"), value: (r) => str(r.phone) },
      { label: c("email"), value: (r) => str(r.email) },
      { label: c("civil_id"), value: (r) => str(r.civil_id) },
      { label: c("passport_number"), value: (r) => str(r.passport_number) },
      { label: c("nationality"), value: (r) => str(r.nationality) },
      { label: c("employer"), value: (r) => str(r.employer) },
      { label: c("employer_phone"), value: (r) => str(r.employer_phone) },
      { label: c("emergency_contact_name"), value: (r) => str(r.emergency_contact_name) },
      { label: c("emergency_contact_phone"), value: (r) => str(r.emergency_contact_phone) },
      { label: c("notes"), value: (r) => str(r.notes) },
    ]
    return buildSheet(sheetName, columns, rows)
  }

  if (entity === "utility_bills") {
    // The utilities list narrows by building (through the unit), status, type
    // and who pays; the export carries the same rows in the same period order
    // the office is looking at (§8.10). Meter readings ride along as typed —
    // consumption is a derived figure the reader's spreadsheet can make.
    let billsQuery = supabase
      .from("utility_bills")
      .select(
        "id, type, bill_number, period_start, period_end, previous_reading, current_reading, amount_baisa, tax_baisa, due_date, status, responsible, units!inner(unit_number, building_id)"
      )
      .is("deleted_at", null)
    if (view.building) billsQuery = billsQuery.eq("units.building_id", view.building)
    if (view.status) billsQuery = billsQuery.eq("status", view.status)
    if (view.type) billsQuery = billsQuery.eq("type", view.type)
    if (view.responsible) billsQuery = billsQuery.eq("responsible", view.responsible)
    const [{ data: base }, { data: internal }, { data: buildings }] = await Promise.all([
      billsQuery.order("period_end", { ascending: asc }).order("id", { ascending: asc }),
      // Notes read through the gated view, exactly as every other entity here
      // reads its internal columns; exports are manager+ so the side is populated.
      supabase.from("utility_bills_internal").select("id, notes"),
      supabase.from("buildings").select("id, name_en").is("deleted_at", null),
    ])
    const note = indexById(internal as Row[] | null)
    const names = new Map(
      (buildings as Row[] | null ?? []).map((b) => [b.id as string, b.name_en as string])
    )
    // Flatten the unit embed once, so every column reads a plain field.
    const rows: Row[] = (base as Row[] | null ?? []).map((b) => {
      const unit = b.units as { unit_number: string; building_id: string } | null
      return {
        ...b,
        ...note.get(b.id as string),
        building_name: unit ? names.get(unit.building_id) ?? null : null,
        unit_number: unit?.unit_number ?? null,
      }
    })
    const columns: Column[] = [
      { label: c("building"), value: (r) => str(r.building_name) },
      { label: c("unit_number"), value: (r) => str(r.unit_number) },
      { label: c("type"), value: (r) => str(r.type) },
      { label: c("bill_number"), value: (r) => str(r.bill_number) },
      { label: c("period_start"), value: (r) => str(r.period_start) },
      { label: c("period_end"), value: (r) => str(r.period_end) },
      { label: c("previous_reading"), value: (r) => str(r.previous_reading) },
      { label: c("current_reading"), value: (r) => str(r.current_reading) },
      { label: c("amount_omr"), value: (r) => baisaToOmr(r.amount_baisa) },
      { label: c("tax_omr"), value: (r) => baisaToOmr(r.tax_baisa) },
      { label: c("due_date"), value: (r) => str(r.due_date) },
      { label: c("status"), value: (r) => str(r.status) },
      { label: c("responsible"), value: (r) => str(r.responsible) },
      { label: c("notes"), value: (r) => str(r.notes) },
    ]
    return buildSheet(sheetName, columns, rows)
  }

  if (entity === "contracts") {
    // The register the contracts list shows, column for column (§8.10): number,
    // unit, tenant, status, the term, how it pays, and the two financial
    // figures. Rent and balance are manager-only on screen (§2) and exports are
    // manager+ by the same gate, so the sheet always carries them. The list
    // orders by end_date — its keyset — and the export follows the same order.
    let q = supabase
      .from("contracts")
      .select(
        "id, contract_number, start_date, end_date, rent_baisa, balance_baisa, payment_frequency, status, units!inner(unit_number, building_id), tenants(name_en)"
      )
      .is("deleted_at", null)
    if (view.building) q = q.eq("units.building_id", view.building)
    if (view.status) q = q.eq("status", view.status)
    const [{ data: base }, { data: buildings }] = await Promise.all([
      q.order("end_date", { ascending: asc }).order("id", { ascending: asc }),
      supabase.from("buildings").select("id, name_en").is("deleted_at", null),
    ])
    const names = new Map(
      (buildings as Row[] | null ?? []).map((b) => [b.id as string, b.name_en as string])
    )
    // Flatten the embeds once, so every column reads a plain field.
    const rows: Row[] = (base as Row[] | null ?? []).map((c0) => {
      const unit = c0.units as { unit_number: string; building_id: string } | null
      return {
        ...c0,
        building_name: unit ? names.get(unit.building_id) ?? null : null,
        unit_number: unit?.unit_number ?? null,
        tenant_name: (c0.tenants as { name_en: string } | null)?.name_en ?? null,
      }
    })
    const columns: Column[] = [
      { label: c("contract_number"), value: (r) => str(r.contract_number) },
      { label: c("building"), value: (r) => str(r.building_name) },
      { label: c("unit_number"), value: (r) => str(r.unit_number) },
      { label: c("tenant"), value: (r) => str(r.tenant_name) },
      { label: c("status"), value: (r) => str(r.status) },
      { label: c("start_date"), value: (r) => text.date(r.start_date) },
      { label: c("end_date"), value: (r) => text.date(r.end_date) },
      { label: c("payment_frequency"), value: (r) => str(r.payment_frequency) },
      { label: c("rent_omr"), value: (r) => baisaToOmr(r.rent_baisa) },
      { label: c("balance_omr"), value: (r) => baisaToOmr(r.balance_baisa) },
    ]
    return buildSheet(sheetName, columns, rows)
  }

  if (entity === "payments") {
    // Money that arrived, exactly as the payments list prints it: receipt, when,
    // how much, how, from whom and for which unit. The whole surface is
    // manager+ through the export gate (§2: staff hold no export), and RLS
    // still decides the rows underneath. The list narrows by method, building
    // and a received window; received_at is a timestamptz, so the "to" bound
    // reaches the end of that day exactly as the list's own query does.
    let q = supabase
      .from("payments")
      .select(
        "id, receipt_number, received_at, method, amount_baisa, reference, contracts!inner(units!inner(unit_number, building_id), tenants(name_en))"
      )
      .is("deleted_at", null)
    if (view.building) q = q.eq("contracts.units.building_id", view.building)
    if (view.method) q = q.eq("method", view.method)
    if (view.from) q = q.gte("received_at", view.from)
    if (view.to) q = q.lte("received_at", `${view.to}T23:59:59.999Z`)
    const [{ data: base }, { data: buildings }] = await Promise.all([
      q.order("received_at", { ascending: asc }).order("id", { ascending: asc }),
      supabase.from("buildings").select("id, name_en").is("deleted_at", null),
    ])
    const names = new Map(
      (buildings as Row[] | null ?? []).map((b) => [b.id as string, b.name_en as string])
    )
    const rows: Row[] = (base as Row[] | null ?? []).map((p) => {
      const contract = p.contracts as {
        units: { unit_number: string; building_id: string } | null
        tenants: { name_en: string } | null
      } | null
      return {
        ...p,
        building_name: contract?.units ? names.get(contract.units.building_id) ?? null : null,
        unit_number: contract?.units?.unit_number ?? null,
        tenant_name: contract?.tenants?.name_en ?? null,
      }
    })
    const columns: Column[] = [
      { label: c("receipt_number"), value: (r) => str(r.receipt_number) },
      { label: c("received_at"), value: (r) => text.date(r.received_at) },
      { label: c("amount_omr"), value: (r) => baisaToOmr(r.amount_baisa) },
      { label: c("method"), value: (r) => str(r.method) },
      { label: c("tenant"), value: (r) => str(r.tenant_name) },
      { label: c("building"), value: (r) => str(r.building_name) },
      { label: c("unit_number"), value: (r) => str(r.unit_number) },
      { label: c("reference"), value: (r) => str(r.reference) },
    ]
    return buildSheet(sheetName, columns, rows)
  }

  if (entity === "cheques") {
    // The cheque register's own columns (§8.2): number, due, amount, status,
    // tenant, unit and bank — due-date order, the register's keyset. The list
    // narrows by status, bank, building and a due window; those travel here so
    // the file matches the screen (§8.10). The register is manager-only as a
    // page and the export gate says the same underneath.
    let q = supabase
      .from("cheques")
      .select(
        "id, cheque_number, bank_name, amount_baisa, due_date, status, contracts!inner(units!inner(unit_number, building_id), tenants(name_en))"
      )
      .is("deleted_at", null)
    if (view.building) q = q.eq("contracts.units.building_id", view.building)
    if (view.status) q = q.eq("status", view.status)
    if (view.bank) q = q.eq("bank_name", view.bank)
    if (view.from) q = q.gte("due_date", view.from)
    if (view.to) q = q.lte("due_date", view.to)
    const [{ data: base }, { data: buildings }] = await Promise.all([
      q.order("due_date", { ascending: asc }).order("id", { ascending: asc }),
      supabase.from("buildings").select("id, name_en").is("deleted_at", null),
    ])
    const names = new Map(
      (buildings as Row[] | null ?? []).map((b) => [b.id as string, b.name_en as string])
    )
    const rows: Row[] = (base as Row[] | null ?? []).map((ch) => {
      const contract = ch.contracts as {
        units: { unit_number: string; building_id: string } | null
        tenants: { name_en: string } | null
      } | null
      return {
        ...ch,
        building_name: contract?.units ? names.get(contract.units.building_id) ?? null : null,
        unit_number: contract?.units?.unit_number ?? null,
        tenant_name: contract?.tenants?.name_en ?? null,
      }
    })
    const columns: Column[] = [
      { label: c("cheque_number"), value: (r) => str(r.cheque_number) },
      { label: c("due_date"), value: (r) => text.date(r.due_date) },
      { label: c("amount_omr"), value: (r) => baisaToOmr(r.amount_baisa) },
      { label: c("status"), value: (r) => str(r.status) },
      { label: c("tenant"), value: (r) => str(r.tenant_name) },
      { label: c("building"), value: (r) => str(r.building_name) },
      { label: c("unit_number"), value: (r) => str(r.unit_number) },
      { label: c("bank_name"), value: (r) => str(r.bank_name) },
    ]
    return buildSheet(sheetName, columns, rows)
  }

  if (entity === "expenses") {
    // The expense ledger's columns as the list prints them (§8.7): the amount is
    // the GROSS figure (amount + tax), the one number the table states, and
    // "invoice" is whether a supplier invoice is attached — read once for the
    // whole set, never per row (§13). Expenses are manager+ everywhere (0006)
    // and the export gate agrees. Newest-first by default, like the ledger.
    let q = supabase
      .from("expenses")
      .select(
        "id, expense_date, category, building_id, unit_id, vendor, amount_baisa, tax_baisa, billable_to_owner"
      )
      .is("deleted_at", null)
    if (view.category) q = q.eq("category", view.category)
    if (view.building) q = q.eq("building_id", view.building)
    if (view.from) q = q.gte("expense_date", view.from)
    if (view.to) q = q.lte("expense_date", view.to)
    if (view.billable) q = q.eq("billable_to_owner", view.billable === "1")
    const [{ data: base }, { data: buildings }, { data: units }, { data: invoices }] =
      await Promise.all([
        q.order("expense_date", { ascending: asc }).order("id", { ascending: asc }),
        supabase.from("buildings").select("id, name_en").is("deleted_at", null),
        supabase.from("units").select("id, unit_number").is("deleted_at", null),
        supabase
          .from("documents")
          .select("entity_id")
          .eq("entity_type", "expense")
          .eq("category", "invoice")
          .is("deleted_at", null),
      ])
    const buildingNames = new Map(
      (buildings as Row[] | null ?? []).map((b) => [b.id as string, b.name_en as string])
    )
    const unitNumbers = new Map(
      (units as Row[] | null ?? []).map((u) => [u.id as string, u.unit_number as string])
    )
    const withInvoice = new Set(
      (invoices as Row[] | null ?? []).map((d) => d.entity_id as string)
    )
    const rows: Row[] = (base as Row[] | null) ?? []
    const columns: Column[] = [
      { label: c("expense_date"), value: (r) => text.date(r.expense_date) },
      { label: c("category"), value: (r) => str(r.category) },
      {
        label: c("amount_omr"),
        value: (r) => baisaToOmr(Number(r.amount_baisa ?? 0) + Number(r.tax_baisa ?? 0)),
      },
      { label: c("building"), value: (r) => buildingNames.get(r.building_id as string) ?? null },
      {
        label: c("unit_number"),
        value: (r) => (r.unit_id ? unitNumbers.get(r.unit_id as string) ?? null : null),
      },
      { label: c("vendor"), value: (r) => str(r.vendor) },
      { label: c("billable_to_owner"), value: (r) => bool(r.billable_to_owner, text) },
      { label: c("invoice"), value: (r) => bool(withInvoice.has(r.id as string), text) },
    ]
    return buildSheet(sheetName, columns, rows)
  }

  if (entity === "maintenance") {
    // The maintenance list's columns (§8.8): what, where, how urgent, where in
    // the process, who raised it, what it cost, and when it was raised — the
    // cost through the manager-gated internal view, exactly as every other
    // entity here reads its internal columns. "active" resolves to the same
    // three statuses the dashboard queue counts (0015), so the export of that
    // view carries exactly the counted set.
    let q = supabase
      .from("maintenance_requests")
      .select(
        "id, title, priority, status, created_at, units!inner(unit_number, building_id), tenants(name_en)"
      )
      .is("deleted_at", null)
    if (view.status === "active") q = q.in("status", [...ACTIVE_STATUSES])
    else if (view.status) q = q.eq("status", view.status)
    if (view.priority) q = q.eq("priority", view.priority)
    if (view.building) q = q.eq("units.building_id", view.building)
    const [{ data: base }, { data: internal }, { data: buildings }] = await Promise.all([
      q.order("created_at", { ascending: asc }).order("id", { ascending: asc }),
      supabase.from("maintenance_requests_internal").select("id, cost_baisa"),
      supabase.from("buildings").select("id, name_en").is("deleted_at", null),
    ])
    const extra = indexById(internal as Row[] | null)
    const names = new Map(
      (buildings as Row[] | null ?? []).map((b) => [b.id as string, b.name_en as string])
    )
    const rows: Row[] = (base as Row[] | null ?? []).map((m) => {
      const unit = m.units as { unit_number: string; building_id: string } | null
      return {
        ...m,
        ...extra.get(m.id as string),
        building_name: unit ? names.get(unit.building_id) ?? null : null,
        unit_number: unit?.unit_number ?? null,
        tenant_name: (m.tenants as { name_en: string } | null)?.name_en ?? null,
      }
    })
    const columns: Column[] = [
      { label: c("title"), value: (r) => str(r.title) },
      { label: c("building"), value: (r) => str(r.building_name) },
      { label: c("unit_number"), value: (r) => str(r.unit_number) },
      { label: c("priority"), value: (r) => str(r.priority) },
      { label: c("status"), value: (r) => str(r.status) },
      { label: c("tenant"), value: (r) => str(r.tenant_name) },
      { label: c("cost_omr"), value: (r) => baisaToOmr(r.cost_baisa) },
      { label: c("created_at"), value: (r) => text.date(r.created_at) },
    ]
    return buildSheet(sheetName, columns, rows)
  }

  // shares, building_owners
  const [{ data: base }, { data: internal }, { data: buildings }, { data: owners }] =
    await Promise.all([
      supabase
        .from("building_owners")
        .select("id, building_id, owner_id, share_percent, is_primary, started_at, ended_at")
        .order("building_id"),
      supabase.from("building_owners_internal").select("id, notes"),
      supabase.from("buildings").select("id, name_en").is("deleted_at", null),
      supabase.from("owners").select("id, name_en").is("deleted_at", null),
    ])
  const note = indexById(internal as Row[] | null)
  const buildingNames = new Map((buildings as Row[] | null ?? []).map((b) => [b.id as string, b.name_en as string]))
  const ownerNames = new Map((owners as Row[] | null ?? []).map((o) => [o.id as string, o.name_en as string]))
  const rows = (base as Row[] | null ?? []).map((s) => ({ ...s, ...note.get(s.id as string) }))
  const columns: Column[] = [
    { label: c("building"), value: (r) => buildingNames.get(r.building_id as string) ?? null },
    { label: c("owner"), value: (r) => ownerNames.get(r.owner_id as string) ?? null },
    { label: c("share_percent"), value: (r) => str(r.share_percent) },
    { label: c("is_primary"), value: (r) => bool(r.is_primary, text) },
    { label: c("started_at"), value: (r) => str(r.started_at) },
    { label: c("ended_at"), value: (r) => str(r.ended_at) },
    { label: c("notes"), value: (r) => str(r.notes) },
  ]
  return buildSheet(sheetName, columns, rows)
}
