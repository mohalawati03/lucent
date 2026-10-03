import { addDays, addMonths, isoDate, isoStamp, startOfMonth } from "./dates"
import { omrToBaisa, type DemoContext } from "./demo"
import { seedId, seedTokenHash } from "./ids"
import { MAINTENANCE_CASES, VENDORS } from "./reference"
import type { Row } from "./types"

/** 0056: a billboard or a parking bay has no water bill and no leaking tap. */
const isIncomeSource = (unit: { type: string }): boolean =>
  ["billboard", "parking", "antenna", "atm", "vending"].includes(unit.type)

export const addOperations = (ctx: DemoContext): void => {
  addExpenses(ctx)
  addUtilityBills(ctx)
  addMaintenance(ctx)
  addDocuments(ctx)
  addNotifications(ctx)
  addInvitations(ctx)
  addSubscription(ctx)
  addAuditTrail(ctx)
}

const EXPENSE_MIX: readonly (readonly [string, number])[] = [
  ["maintenance", 30],
  ["utilities", 16],
  ["municipality", 12],
  ["cleaning", 14],
  ["security", 10],
  ["insurance", 6],
  ["management_fee", 8],
  ["other", 4],
]

const EXPENSE_RANGE_OMR: Record<string, [number, number]> = {
  maintenance: [20, 350],
  utilities: [30, 200],
  municipality: [50, 400],
  cleaning: [60, 150],
  security: [150, 300],
  insurance: [200, 900],
  management_fee: [120, 600],
  other: [10, 100],
}

const addExpenses = (ctx: DemoContext): void => {
  const { rng, today, orgId, buildings, units } = ctx

  buildings.forEach((building) => {
    const buildingUnits = units.filter((unit) => unit.buildingId === building.id && !isIncomeSource(unit))

    for (let index = 0; index < 8; index += 1) {
      const category = rng.weighted(EXPENSE_MIX)
      const [min, max] = EXPENSE_RANGE_OMR[category]
      const expenseDate = addDays(today, -rng.int(5, 350))
      const againstUnit = category === "maintenance" && rng.bool(0.5)

      ctx.rows.expenses.push({
        id: seedId("expense", building.id, index),
        org_id: orgId,
        building_id: building.id,
        unit_id: againstUnit ? rng.pick(buildingUnits).id : null,
        category,
        amount_baisa: omrToBaisa(rng.int(min, max)),
        tax_baisa: 0,
        expense_date: isoDate(expenseDate),
        vendor: category === "management_fee" ? "Al Manara Property Management" : rng.pick(VENDORS),
        invoice_number: `INV-${rng.int(10_000, 99_999)}`,
        document_url: null,
        billable_to_owner: category !== "other",
        notes: null,
        deleted_at: null,
        deleted_by: null,
        created_at: isoStamp(expenseDate, 14, 0),
        updated_at: isoStamp(expenseDate, 14, 0),
      })
    }
  })
}

const addUtilityBills = (ctx: DemoContext): void => {
  const { rng, today, orgId, units } = ctx
  const leased = units.filter((unit) => ctx.currentLease.has(unit.id) && !isIncomeSource(unit))
  const billed = rng.shuffle(leased).slice(0, 46)

  billed.forEach((unit, unitIndex) => {
    for (let monthsAgo = 3; monthsAgo >= 1; monthsAgo -= 1) {
      const periodStart = startOfMonth(addMonths(today, -monthsAgo))
      const periodEnd = addDays(addMonths(periodStart, 1), -1)
      const dueDate = addDays(periodEnd, 21)
      const type = unitIndex % 3 === 0 && monthsAgo === 1 ? "water" : "electricity"
      const previousReading = rng.int(12_000, 48_000)
      const consumption = type === "water" ? rng.int(8, 40) : rng.int(180, 900)
      const unpaid = monthsAgo === 1 && rng.bool(0.35)

      ctx.rows.utility_bills.push({
        id: seedId("utility_bill", unit.id, monthsAgo, type),
        org_id: orgId,
        unit_id: unit.id,
        type,
        period_start: isoDate(periodStart),
        period_end: isoDate(periodEnd),
        previous_reading: previousReading,
        current_reading: previousReading + consumption,
        amount_baisa:
          type === "water"
            ? omrToBaisa(rng.int(3, 14))
            : omrToBaisa(rng.int(9, 45)),
        tax_baisa: 0,
        due_date: isoDate(dueDate),
        status: unpaid ? "unpaid" : "paid",
        paid_at: unpaid ? null : isoStamp(addDays(dueDate, -rng.int(1, 12)), 12, 0),
        bill_number: `${type === "water" ? "DIAM" : "MZ"}-${rng.int(100_000, 999_999)}`,
        responsible: "tenant",
        notes: null,
        deleted_at: null,
        deleted_by: null,
        created_at: isoStamp(addDays(periodEnd, 2), 9, 0),
        updated_at: isoStamp(addDays(periodEnd, 2), 9, 0),
      })
    }
  })
}

/**
 * Exactly two requests are left open, which is what the dashboard task queue
 * counts. The rest are spread across the lifecycle so the maintenance list has
 * a believable history behind it.
 */
const MAINTENANCE_STAGES: { status: string; count: number }[] = [
  { status: "open", count: 2 },
  { status: "assigned", count: 3 },
  { status: "in_progress", count: 2 },
  { status: "resolved", count: 9 },
  { status: "closed", count: 6 },
]

const addMaintenance = (ctx: DemoContext): void => {
  const { rng, today, orgId, staff, units } = ctx
  const leased = rng.shuffle(units.filter((unit) => ctx.currentLease.has(unit.id) && !isIncomeSource(unit)))
  const assignees = staff.filter((member) => member.role !== "owner")

  let cursor = 0
  MAINTENANCE_STAGES.forEach((stage) => {
    for (let index = 0; index < stage.count; index += 1) {
      const unit = leased[cursor % leased.length]
      const lease = ctx.currentLease.get(unit.id)
      const problem = rng.pick(MAINTENANCE_CASES)
      const settled = stage.status === "resolved" || stage.status === "closed"
      const openedAt = addDays(today, settled ? -rng.int(35, 300) : -rng.int(1, 20))
      const assignedAt = stage.status === "open" ? null : addDays(openedAt, rng.int(0, 2))
      const resolvedAt = settled ? addDays(openedAt, rng.int(3, 14)) : null

      ctx.rows.maintenance_requests.push({
        id: seedId("maintenance", unit.id, stage.status, index),
        org_id: orgId,
        unit_id: unit.id,
        tenant_id: lease?.tenantId ?? null,
        title: problem.title,
        description: `Reported by the tenant for unit ${unit.unitNumber}.`,
        priority: rng.weighted([
          ["normal", 60],
          ["low", 25],
          ["urgent", 15],
        ] as const),
        category: problem.category,
        status: stage.status,
        assigned_to: assignedAt ? rng.pick(assignees).id : null,
        vendor_name: assignedAt ? rng.pick(VENDORS) : null,
        vendor_phone: assignedAt ? `+968 24${rng.int(100_000, 999_999)}` : null,
        cost_baisa: settled ? omrToBaisa(rng.int(8, 220)) : 0,
        billable_to: rng.weighted([
          ["owner", 70],
          ["tenant", 20],
          ["office", 10],
        ] as const),
        photo_urls: [],
        assigned_at: assignedAt ? isoStamp(assignedAt, 9, 45) : null,
        resolved_at: resolvedAt ? isoStamp(resolvedAt, 15, 30) : null,
        closed_at:
          stage.status === "closed" && resolvedAt
            ? isoStamp(addDays(resolvedAt, rng.int(1, 5)), 16, 0)
            : null,
        resolution_note: settled ? "Attended by the vendor and confirmed with the tenant." : null,
        deleted_at: null,
        deleted_by: null,
        created_at: isoStamp(openedAt, 8, 40),
        updated_at: isoStamp(resolvedAt ?? assignedAt ?? openedAt, 15, 30),
      })

      cursor += 1
    }
  })
}

/**
 * Metadata only. No file exists behind these URLs — the demo storage bucket is
 * empty, and inventing a signed URL that 404s reads worse in front of a client
 * than an honest "no documents yet".
 */
const addDocuments = (ctx: DemoContext): void => {
  const { rng, today, orgId, staff } = ctx
  const uploader = staff.find((member) => member.role === "manager") ?? staff[0]
  const contracts = ctx.rows.contracts.filter((row) => row.status === "active").slice(0, 14)
  const tenants = ctx.rows.tenants.slice(0, 10)

  contracts.forEach((contract, index) => {
    const uploadedAt = addDays(today, -rng.int(20, 300))
    ctx.rows.documents.push({
      id: seedId("document", "contract", contract.id as string),
      org_id: orgId,
      entity_type: "contract",
      entity_id: contract.id,
      file_url: `documents/${orgId}/contracts/${contract.id}.pdf`,
      file_name: `Tenancy contract ${index + 1}.pdf`,
      file_size: rng.int(180_000, 900_000),
      mime_type: "application/pdf",
      category: "contract",
      visible_to_tenant: true,
      visible_to_owner: true,
      uploaded_by: uploader.id,
      uploaded_at: isoStamp(uploadedAt, 10, 0),
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(uploadedAt, 10, 0),
      updated_at: isoStamp(uploadedAt, 10, 0),
    })
  })

  tenants.forEach((tenant) => {
    const uploadedAt = addDays(today, -rng.int(20, 300))
    ctx.rows.documents.push({
      id: seedId("document", "tenant", tenant.id as string),
      org_id: orgId,
      entity_type: "tenant",
      entity_id: tenant.id,
      file_url: `documents/${orgId}/ids/${tenant.id}.jpg`,
      file_name: "Civil ID copy.jpg",
      file_size: rng.int(90_000, 400_000),
      mime_type: "image/jpeg",
      category: "id_copy",
      visible_to_tenant: false,
      visible_to_owner: false,
      uploaded_by: uploader.id,
      uploaded_at: isoStamp(uploadedAt, 10, 5),
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(uploadedAt, 10, 5),
      updated_at: isoStamp(uploadedAt, 10, 5),
    })
  })
}

const NOTIFICATION_PLAN: {
  type: string
  titleEn: string
  titleAr: string
  bodyEn: string
  bodyAr: string
  daysAgo: number
  read: boolean
}[] = [
  {
    type: "cheque_bounced",
    titleEn: "Cheque bounced",
    titleAr: "شيك مرتجع",
    bodyEn: "A cheque was returned by the bank for insufficient funds.",
    bodyAr: "أعاد البنك شيكا لعدم كفاية الرصيد.",
    daysAgo: 2,
    read: false,
  },
  {
    type: "contract_expiring",
    titleEn: "Contract expiring in 30 days",
    titleAr: "عقد ينتهي خلال 30 يوما",
    bodyEn: "A tenancy contract ends within 30 days and has not been renewed.",
    bodyAr: "ينتهي عقد إيجار خلال 30 يوما ولم يجدد بعد.",
    daysAgo: 3,
    read: false,
  },
  {
    type: "cheque_due",
    titleEn: "Cheques due this week",
    titleAr: "شيكات مستحقة هذا الأسبوع",
    bodyEn: "Seven cheques are ready to deposit.",
    bodyAr: "سبعة شيكات جاهزة للإيداع.",
    daysAgo: 1,
    read: false,
  },
  {
    type: "unit_vacant",
    titleEn: "Unit vacant beyond 30 days",
    titleAr: "وحدة شاغرة أكثر من 30 يوما",
    bodyEn: "A unit has been empty for more than a month.",
    bodyAr: "وحدة شاغرة منذ أكثر من شهر.",
    daysAgo: 5,
    read: true,
  },
  {
    type: "maintenance_raised",
    titleEn: "Maintenance request raised",
    titleAr: "طلب صيانة جديد",
    bodyEn: "A tenant reported a problem from the portal.",
    bodyAr: "أبلغ مستأجر عن مشكلة من البوابة.",
    daysAgo: 4,
    read: true,
  },
  {
    type: "payment_received",
    titleEn: "Payment received",
    titleAr: "تم استلام دفعة",
    bodyEn: "A rent payment was recorded and a receipt was issued.",
    bodyAr: "تم تسجيل دفعة إيجار وإصدار إيصال.",
    daysAgo: 6,
    read: true,
  },
]

const addNotifications = (ctx: DemoContext): void => {
  const { today, orgId, staff } = ctx
  const recipients = staff.filter((member) => member.role !== "staff")

  recipients.forEach((member) => {
    NOTIFICATION_PLAN.forEach((plan) => {
      const createdAt = addDays(today, -plan.daysAgo)
      ctx.rows.notifications.push({
        id: seedId("notification", member.id, plan.type),
        org_id: orgId,
        user_id: member.id,
        type: plan.type,
        title_en: plan.titleEn,
        title_ar: plan.titleAr,
        body_en: plan.bodyEn,
        body_ar: plan.bodyAr,
        entity_type: null,
        entity_id: null,
        read_at: plan.read ? isoStamp(addDays(createdAt, 1), 8, 0) : null,
        created_at: isoStamp(createdAt, 7, 30),
        updated_at: isoStamp(createdAt, 7, 30),
      })
    })
  })
}

const addInvitations = (ctx: DemoContext): void => {
  const { today, orgId, staff, owners } = ctx
  const invitedBy = staff[0].id

  const rows: Row[] = [
    {
      id: seedId("invitation", orgId, "accepted-staff"),
      org_id: orgId,
      email: "anil.varghese@almanara.om",
      phone: null,
      role: "staff",
      linked_entity_id: null,
      token_hash: seedTokenHash(orgId, "accepted-staff"),
      expires_at: isoStamp(addDays(today, -290)),
      accepted_at: isoStamp(addDays(today, -296)),
      revoked_at: null,
      invited_by: invitedBy,
      created_at: isoStamp(addDays(today, -297)),
      updated_at: isoStamp(addDays(today, -296)),
    },
    {
      id: seedId("invitation", orgId, "pending-manager"),
      org_id: orgId,
      email: "hilal.alnabhani@almanara.om",
      phone: null,
      role: "manager",
      linked_entity_id: null,
      token_hash: seedTokenHash(orgId, "pending-manager"),
      expires_at: isoStamp(addDays(today, 6)),
      accepted_at: null,
      revoked_at: null,
      invited_by: invitedBy,
      created_at: isoStamp(addDays(today, -1)),
      updated_at: isoStamp(addDays(today, -1)),
    },
    {
      id: seedId("invitation", orgId, "pending-owner-portal"),
      org_id: orgId,
      email: null,
      phone: "+968 9155 4020",
      role: "owner_portal",
      linked_entity_id: owners[7].id,
      token_hash: seedTokenHash(orgId, "pending-owner-portal"),
      expires_at: isoStamp(addDays(today, 12)),
      accepted_at: null,
      revoked_at: null,
      invited_by: invitedBy,
      created_at: isoStamp(addDays(today, -2)),
      updated_at: isoStamp(addDays(today, -2)),
    },
  ]

  ctx.rows.invitations.push(...rows)
}

/**
 * One month of the demo office's subscription at list terms — 0064's meter:
 * the bracket of the whole active count, within the 25 OMR minimum and the
 * 250 OMR maximum. Restated rather than imported: the seed is a database
 * package and stays free of the app's sources.
 */
const listMonth = (active: number) => {
  const rate = active <= 100 ? 950 : active <= 250 ? 850 : active <= 500 ? 750 : 650
  const subtotal = active * rate
  return {
    rate,
    subtotal,
    amount: Math.min(Math.max(subtotal, 25_000), 250_000),
    floorApplied: subtotal < 25_000,
    capApplied: subtotal > 250_000,
  }
}

const addSubscription = (ctx: DemoContext): void => {
  const { today, orgId, units } = ctx
  const unitCount = units.length

  // The 1st-of-month snapshot Lucent bills from, walked backwards so the
  // platform admin's units-under-management chart has a slope.
  for (let monthsAgo = 11; monthsAgo >= 0; monthsAgo -= 1) {
    const countedAt = startOfMonth(addMonths(today, -monthsAgo))
    ctx.rows.unit_count_snapshots.push({
      id: seedId("unit_count_snapshot", orgId, monthsAgo),
      org_id: orgId,
      counted_at: isoStamp(countedAt, 0, 5),
      unit_count: Math.max(24, unitCount - monthsAgo * 9),
      note: monthsAgo === 11 ? "First month after onboarding" : null,
      created_at: isoStamp(countedAt, 0, 5),
      updated_at: isoStamp(countedAt, 0, 5),
    })
  }

  for (let monthsAgo = 2; monthsAgo >= 0; monthsAgo -= 1) {
    const periodStart = startOfMonth(addMonths(today, -monthsAgo))
    const periodEnd = addMonths(periodStart, 1)
    const quantity = Math.max(24, unitCount - monthsAgo * 9)
    const month = listMonth(quantity)
    const amount = month.amount
    const invoiceId = seedId("subscription_invoice", orgId, monthsAgo)
    const paid = monthsAgo > 0

    // Numbered explicitly, in a band far above the platform sequence, so a
    // reseed does not renumber the demo invoices and a real invoice can never
    // collide with them.
    ctx.rows.subscription_invoices.push({
      id: invoiceId,
      org_id: orgId,
      invoice_number: `LC-${periodStart.getUTCFullYear()}-9000${3 - monthsAgo}`,
      period_start: isoDate(periodStart),
      period_end: isoDate(periodEnd),
      subtotal_baisa: amount,
      discount_baisa: 0,
      tax_baisa: 0,
      total_baisa: amount,
      status: paid ? "paid" : "sent",
      issued_at: isoStamp(periodStart, 6, 0),
      due_at: isoStamp(addDays(periodStart, 14), 6, 0),
      paid_at: paid ? isoStamp(addDays(periodStart, 4), 10, 0) : null,
      payment_reference: paid ? `TRF-${periodStart.getUTCFullYear()}-${monthsAgo}` : null,
      pdf_url: null,
      created_at: isoStamp(periodStart, 6, 0),
      updated_at: isoStamp(periodStart, 6, 0),
    })

    ctx.rows.subscription_invoice_lines.push({
      id: seedId("subscription_invoice_line", invoiceId, "property"),
      org_id: orgId,
      invoice_id: invoiceId,
      product: "property",
      quantity,
      unit_rate_baisa: month.rate,
      period_start: isoDate(periodStart),
      period_end: isoDate(periodEnd),
      amount_baisa: amount,
      tax_baisa: 0,
      description: `Lucent Property - ${quantity} active units × ${month.rate} baisa/mo`,
      line_kind: "subscription",
      active_units: quantity,
      archived_units: 0,
      counted_at: isoStamp(periodStart, 0, 5),
      bracket_rate_baisa: month.rate,
      rate_source: "bracket",
      monthly_subtotal_baisa: month.subtotal,
      floor_baisa: 25_000,
      cap_baisa: 250_000,
      floor_applied: month.floorApplied,
      cap_applied: month.capApplied,
      paid_months: 1,
      created_at: isoStamp(periodStart, 6, 0),
      updated_at: isoStamp(periodStart, 6, 0),
    })
  }
}

/**
 * A sample of the trail §14 rule 6 requires, not the whole of it. The app
 * writes audit rows as it goes; this is only enough for the audit view to have
 * something to render on a fresh demo.
 */
const addAuditTrail = (ctx: DemoContext): void => {
  const { rng, today, orgId, staff } = ctx
  const actors = staff.filter((member) => member.role !== "owner")

  const sources: { table: keyof typeof ctx.rows; entity: string; action: string }[] = [
    { table: "contracts", entity: "contract", action: "contract.created" },
    { table: "cheques", entity: "cheque", action: "cheque.recorded" },
    { table: "payments", entity: "payment", action: "payment.recorded" },
    { table: "expenses", entity: "expense", action: "expense.created" },
  ]

  sources.forEach((source) => {
    const rows = ctx.rows[source.table].slice(-9)
    rows.forEach((row, index) => {
      const at = addDays(today, -rng.int(1, 40))
      ctx.rows.audit_log.push({
        id: seedId("audit", source.entity, index, String(row.id)),
        org_id: orgId,
        user_id: rng.pick(actors).id,
        action: source.action,
        entity_type: source.entity,
        entity_id: row.id,
        before_json: null,
        after_json: { id: row.id, status: row.status ?? null },
        ip_address: `94.200.${rng.int(1, 254)}.${rng.int(1, 254)}`,
        user_agent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        created_at: isoStamp(at, 12, 15),
      })
    })
  })
}
