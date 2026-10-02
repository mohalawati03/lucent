import { addDays, addMonths, daysBetween, isoDate, isoStamp } from "./dates"
import { nextTenant, type DemoContext, type TenantRef, type UnitRef } from "./demo"
import { seedId } from "./ids"

type ContractStatus =
  | "draft"
  | "active"
  | "expiring"
  | "expired"
  | "terminated"
  | "renewed"

type Frequency = "monthly" | "quarterly" | "semi_annual" | "annual"

const MONTHS_PER_PERIOD: Record<Frequency, number> = {
  monthly: 1,
  quarterly: 3,
  semi_annual: 6,
  annual: 12,
}

const FREQUENCY_MIX: readonly (readonly [Frequency, number])[] = [
  ["monthly", 30],
  ["quarterly", 40],
  ["semi_annual", 18],
  ["annual", 12],
]

const BOUNCE_REASONS = [
  "Insufficient funds",
  "Account closed",
  "Signature differs from specimen",
  "Payment stopped by drawer",
]

const TERMINATION_REASONS = [
  "Tenant relocated abroad",
  "Job transfer to Sohar",
  "Mutual agreement, unit required by the owner",
  "Non-payment of rent",
]

type ChargeDraft = {
  id: string
  contractId: string
  dueDate: Date
  periodStart: Date
  periodEnd: Date
  amountBaisa: number
  paidBaisa: number
  status: string
  chequeId: string | null
  notes: string | null
  /** Whether the contract is the one in force today, for story selection. */
  live: boolean
}

type ChequeDraft = {
  id: string
  contractId: string
  number: string
  bank: string
  accountName: string
  amountBaisa: number
  dueDate: Date
  status: string
  depositedAt: Date | null
  clearedAt: Date | null
  bouncedAt: Date | null
  bounceReason: string | null
  replacedBy: string | null
  notes: string | null
}

type LeaseState = {
  charges: ChargeDraft[]
  cheques: Map<string, ChequeDraft>
  usedChequeNumbers: Set<string>
}

type ContractSpec = {
  unit: UnitRef
  tenant: TenantRef
  start: Date
  end: Date
  status: ContractStatus
  frequency: Frequency
  rentBaisa: number
  paysByCheque: boolean
  renewedFrom?: string
  terminatedAt?: Date
  live: boolean
}

/**
 * rent_baisa is the MONTHLY rent, and a rent_charge covers
 * rent_baisa x months-in-period. That is how a landlord quotes a flat, and it
 * keeps rent comparable between a monthly and an annual contract. Anything
 * reading contracts.rent_baisa must multiply, not assume the column already
 * matches payment_frequency.
 */
export const addLeases = (ctx: DemoContext): void => {
  const state: LeaseState = {
    charges: [],
    cheques: new Map(),
    usedChequeNumbers: new Set(),
  }

  const occupied = ctx.units.filter((unit) => unit.status === "occupied")
  const reserved = ctx.units.filter((unit) => unit.status === "reserved")
  const vacant = ctx.units.filter((unit) => unit.status === "vacant")

  addCurrentLeases(ctx, state, ctx.rng.shuffle(occupied))
  addPastLeases(ctx, state, vacant)
  addDraftLeases(ctx, reserved)

  applyChequeStories(ctx, state)
  emitLeaseRows(ctx, state)
}

const addCurrentLeases = (
  ctx: DemoContext,
  state: LeaseState,
  units: UnitRef[]
): void => {
  const { rng, today } = ctx

  units.forEach((unit, index) => {
    // Four contracts land inside 30 days and six more inside 60, so the "renew"
    // rows on the dashboard queue are populated on any day the seed is run.
    const daysToEnd =
      index < 4 ? rng.int(8, 28) : index < 10 ? rng.int(32, 58) : rng.int(66, 350)

    const end = addDays(today, daysToEnd)
    const start = addDays(addMonths(end, -12), 1)
    // An income source is let to its company on one annual cheque, the way
    // a billboard or an antenna is (the rental page's own words).
    const frequency: Frequency = unit.lessee ? "annual" : rng.weighted(FREQUENCY_MIX)
    const paysByCheque = unit.lessee ? true : rng.bool(0.7)
    const status: ContractStatus = daysToEnd > 60 ? "active" : "expiring"

    let tenant = unit.lessee ?? nextTenant(ctx)
    let renewedFrom: string | undefined

    if (!unit.lessee && rng.bool(0.27)) {
      // A renewal keeps the tenant and links back, so the unit timeline reads
      // as one tenancy rather than two strangers.
      const priorEnd = addDays(start, -1)
      const priorStart = addDays(addMonths(priorEnd, -12), 1)
      renewedFrom = createContract(ctx, state, {
        unit,
        tenant,
        start: priorStart,
        end: priorEnd,
        status: "renewed",
        frequency,
        rentBaisa: priorRent(unit.marketRentBaisa),
        paysByCheque,
        live: false,
      })
    } else if (!unit.lessee && rng.bool(0.09)) {
      // The previous tenant left early and someone else moved in.
      const priorTenant = tenant
      const priorEnd = addDays(start, -1)
      const priorStart = addDays(addMonths(priorEnd, -12), 1)
      createContract(ctx, state, {
        unit,
        tenant: priorTenant,
        start: priorStart,
        end: priorEnd,
        status: "terminated",
        frequency,
        rentBaisa: priorRent(unit.marketRentBaisa),
        paysByCheque,
        terminatedAt: addDays(priorEnd, -rng.int(45, 120)),
        live: false,
      })
      tenant = nextTenant(ctx)
    }

    const contractId = createContract(ctx, state, {
      unit,
      tenant,
      start,
      end,
      status,
      frequency,
      rentBaisa: unit.marketRentBaisa,
      paysByCheque,
      renewedFrom,
      live: true,
    })

    ctx.currentLease.set(unit.id, { contractId, tenantId: tenant.id })
  })
}

/** Vacant units carry the contract that explains why they are empty. */
const addPastLeases = (ctx: DemoContext, state: LeaseState, units: UnitRef[]): void => {
  const { rng, today } = ctx

  units.forEach((unit, index) => {
    const vacantRow = ctx.rows.units.find((row) => row.id === unit.id)
    const vacantSince = vacantRow?.vacant_since
    if (typeof vacantSince !== "string") return

    const end = new Date(`${vacantSince}T00:00:00Z`)
    if (daysBetween(end, today) > 330) return

    const start = addDays(addMonths(end, -12), 1)
    const terminated = index % 3 === 2

    createContract(ctx, state, {
      unit,
      tenant: nextTenant(ctx),
      start,
      end,
      status: terminated ? "terminated" : "expired",
      frequency: rng.weighted(FREQUENCY_MIX),
      rentBaisa: priorRent(unit.marketRentBaisa),
      paysByCheque: rng.bool(0.7),
      terminatedAt: terminated ? addDays(end, -rng.int(30, 90)) : undefined,
      live: false,
    })
  })
}

/** A reserved unit has a signed-but-unstarted contract and no schedule yet. */
const addDraftLeases = (ctx: DemoContext, units: UnitRef[]): void => {
  const { rng, today, orgId } = ctx

  units.forEach((unit) => {
    const tenant = nextTenant(ctx)
    const start = addDays(today, rng.int(10, 30))
    const end = addDays(addMonths(start, 12), -1)

    ctx.rows.contracts.push({
      id: seedId("contract", unit.id, isoDate(start)),
      org_id: orgId,
      unit_id: unit.id,
      tenant_id: tenant.id,
      contract_number: null,
      start_date: isoDate(start),
      end_date: isoDate(end),
      rent_baisa: unit.marketRentBaisa,
      payment_frequency: "monthly",
      deposit_baisa: unit.marketRentBaisa,
      deposit_returned_baisa: 0,
      deposit_returned_at: null,
      municipality_attested: false,
      attestation_number: null,
      attested_at: null,
      status: "draft",
      renewed_from_contract_id: null,
      terminated_at: null,
      termination_reason: null,
      balance_baisa: 0,
      notes: "Awaiting deposit and municipality attestation",
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(addDays(today, -rng.int(2, 9)), 10, 40),
      updated_at: isoStamp(addDays(today, -rng.int(0, 2)), 10, 40),
    })
  })
}

const priorRent = (marketRentBaisa: number): number => {
  const omr = marketRentBaisa / 1000
  return Math.round((omr * 0.93) / 5) * 5 * 1000
}

const createContract = (
  ctx: DemoContext,
  state: LeaseState,
  spec: ContractSpec
): string => {
  const { rng, today, orgId } = ctx
  const id = seedId("contract", spec.unit.id, isoDate(spec.start))
  const attested = spec.status !== "draft" && rng.bool(0.82)

  ctx.rows.contracts.push({
    id,
    org_id: orgId,
    unit_id: spec.unit.id,
    tenant_id: spec.tenant.id,
    contract_number: null,
    start_date: isoDate(spec.start),
    end_date: isoDate(spec.end),
    rent_baisa: spec.rentBaisa,
    payment_frequency: spec.frequency,
    deposit_baisa: spec.rentBaisa,
    deposit_returned_baisa:
      spec.status === "terminated" ? Math.round((spec.rentBaisa * 0.75) / 1000) * 1000 : 0,
    deposit_returned_at:
      spec.status === "terminated" && spec.terminatedAt
        ? isoStamp(addDays(spec.terminatedAt, 14), 12, 0)
        : null,
    municipality_attested: attested,
    attestation_number: attested
      ? `MCT/TC/${spec.start.getUTCFullYear()}/${rng.int(10_000, 99_999)}`
      : null,
    attested_at: attested ? isoStamp(addDays(spec.start, rng.int(5, 20)), 11, 0) : null,
    status: spec.status,
    renewed_from_contract_id: spec.renewedFrom ?? null,
    terminated_at: spec.terminatedAt ? isoStamp(spec.terminatedAt, 12, 0) : null,
    termination_reason: spec.terminatedAt ? rng.pick(TERMINATION_REASONS) : null,
    balance_baisa: 0,
    notes: null,
    deleted_at: null,
    deleted_by: null,
    created_at: isoStamp(addDays(spec.start, -rng.int(3, 14)), 10, 20),
    updated_at: isoStamp(
      spec.terminatedAt ?? (spec.end < today ? spec.end : addDays(today, -rng.int(1, 30))),
      10,
      20
    ),
  })

  addSchedule(ctx, state, spec, id)
  return id
}

const addSchedule = (
  ctx: DemoContext,
  state: LeaseState,
  spec: ContractSpec,
  contractId: string
): void => {
  const { rng, today } = ctx
  const months = MONTHS_PER_PERIOD[spec.frequency]
  const periods = Math.max(1, Math.round(12 / months))
  const chequeBase = spec.paysByCheque ? reserveChequeRun(ctx, state, periods) : null

  for (let index = 0; index < periods; index += 1) {
    const periodStart = addMonths(spec.start, index * months)
    const periodEnd = addDays(addMonths(spec.start, (index + 1) * months), -1)
    const dueDate = periodStart
    const amountBaisa = spec.rentBaisa * months
    const daysPast = daysBetween(dueDate, today)

    const afterTermination = spec.terminatedAt !== undefined && dueDate > spec.terminatedAt
    const chargeId = seedId("rent_charge", contractId, index)

    let chequeId: string | null = null
    if (chequeBase !== null) {
      const cheque: ChequeDraft = {
        id: seedId("cheque", contractId, index),
        contractId,
        number: chequeBase(index),
        bank: spec.tenant.bank,
        accountName: spec.tenant.nameEn,
        amountBaisa,
        dueDate,
        status: "pending",
        depositedAt: null,
        clearedAt: null,
        bouncedAt: null,
        bounceReason: null,
        replacedBy: null,
        notes: null,
      }

      if (afterTermination) {
        // Post-dated cheques for periods the tenant never occupied are handed
        // back or stopped; they are not income and must not read as pending.
        cheque.status = index % 2 === 0 ? "returned" : "cancelled"
        cheque.notes =
          cheque.status === "returned"
            ? "Returned to the tenant on termination"
            : "Cancelled after early termination"
      } else if (daysPast >= 0) {
        cheque.status = "cleared"
        cheque.depositedAt = addDays(dueDate, rng.int(1, 3))
        cheque.clearedAt = addDays(cheque.depositedAt, rng.int(1, 3))
      }

      state.cheques.set(cheque.id, cheque)
      chequeId = cheque.id
    }

    const paid = afterTermination ? 0 : daysPast >= 0
    state.charges.push({
      id: chargeId,
      contractId,
      dueDate,
      periodStart,
      periodEnd,
      amountBaisa,
      paidBaisa: paid ? amountBaisa : 0,
      status: afterTermination ? "waived" : paid ? "paid" : "upcoming",
      chequeId,
      notes: afterTermination ? "Waived after early termination" : null,
      live: spec.live,
    })
  }
}

/** Cheque numbers are unique per organisation, so a run is reserved up front. */
const reserveChequeRun = (
  ctx: DemoContext,
  state: LeaseState,
  length: number
): ((index: number) => string) => {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const base = ctx.rng.int(100_000, 940_000)
    const wanted = Array.from({ length: length + 4 }, (_, i) => String(base + i))
    if (wanted.some((number) => state.usedChequeNumbers.has(number))) continue
    wanted.forEach((number) => state.usedChequeNumbers.add(number))
    return (index: number) => String(base + index)
  }
  throw new Error("could not reserve a free cheque number run")
}

/**
 * The natural pass leaves every past cheque cleared, which is a world with
 * nothing wrong in it and therefore a useless demo. This deals out the exact
 * problems the dashboard's task queue is built to surface.
 */
const applyChequeStories = (ctx: DemoContext, state: LeaseState): void => {
  const { rng, today } = ctx
  const claimed = new Set<string>()

  const liveCharges = state.charges
    .filter((charge) => charge.live)
    .map((charge) => ({ charge, daysPast: daysBetween(charge.dueDate, today) }))

  const past = liveCharges
    .filter((entry) => entry.daysPast >= 0)
    .sort((a, b) => a.daysPast - b.daysPast || a.charge.id.localeCompare(b.charge.id))

  const withCheque = past.filter((entry) => entry.charge.chequeId !== null)
  const withoutCheque = past.filter((entry) => entry.charge.chequeId === null)

  const take = (
    source: typeof past,
    count: number,
    predicate: (entry: (typeof past)[number]) => boolean
  ): typeof past => {
    const picked: typeof past = []
    const contracts = new Set<string>()
    for (const entry of source) {
      if (picked.length === count) break
      if (claimed.has(entry.charge.id)) continue
      if (contracts.has(entry.charge.contractId)) continue
      if (!predicate(entry)) continue
      claimed.add(entry.charge.id)
      contracts.add(entry.charge.contractId)
      picked.push(entry)
    }
    return picked
  }

  // Sitting in the drawer waiting for a bank run — the bulk action on the
  // dashboard exists for exactly this pile.
  for (const { charge } of take(withCheque, 7, (entry) => entry.daysPast <= 12)) {
    const cheque = state.cheques.get(charge.chequeId as string)
    if (!cheque) continue
    cheque.status = "pending"
    cheque.depositedAt = null
    cheque.clearedAt = null
    charge.status = "due"
    charge.paidBaisa = 0
  }

  // Deposited, not yet cleared: money the office believes it has.
  for (const { charge } of take(withCheque, 5, (entry) => entry.daysPast <= 20)) {
    const cheque = state.cheques.get(charge.chequeId as string)
    if (!cheque) continue
    cheque.status = "deposited"
    cheque.depositedAt = addDays(cheque.dueDate, rng.int(1, 3))
    cheque.clearedAt = null
    charge.status = "due"
    charge.paidBaisa = 0
  }

  // Three bounced and still unresolved, the top row of the task queue.
  for (const { charge } of take(
    withCheque,
    3,
    (entry) => entry.daysPast >= 18 && entry.daysPast <= 110
  )) {
    const cheque = state.cheques.get(charge.chequeId as string)
    if (!cheque) continue
    cheque.status = "bounced"
    cheque.depositedAt = addDays(cheque.dueDate, rng.int(1, 3))
    cheque.clearedAt = null
    cheque.bouncedAt = addDays(cheque.dueDate, rng.int(4, 9))
    cheque.bounceReason = rng.pick(BOUNCE_REASONS)
    charge.status = "overdue"
    charge.paidBaisa = 0
  }

  // Two more overdue with no cheque behind them — the office is chasing a
  // transfer that never arrived.
  for (const { charge } of take(
    withoutCheque,
    2,
    (entry) => entry.daysPast >= 18 && entry.daysPast <= 110
  )) {
    charge.status = "overdue"
    charge.paidBaisa = 0
  }

  // Bounced then replaced. Two simple chains and one two-link chain, because
  // the replacement chain is the part every other system gets wrong.
  const replacements = take(
    withCheque,
    3,
    (entry) => entry.daysPast >= 45 && entry.daysPast <= 260
  )
  // Replacement cheques come from a reserved block above every run handed out
  // by reserveChequeRun, so a replacement can never collide with a scheduled
  // cheque number.
  let replacementNumber = 950_001

  replacements.forEach(({ charge }, index) => {
    const original = state.cheques.get(charge.chequeId as string)
    if (!original) return

    original.status = "replaced"
    original.depositedAt = addDays(original.dueDate, 2)
    original.bouncedAt = addDays(original.dueDate, 5)
    original.bounceReason = rng.pick(BOUNCE_REASONS)

    const chain = index === 2 ? 2 : 1
    let previous = original

    for (let link = 0; link < chain; link += 1) {
      const isLast = link === chain - 1
      const replacement: ChequeDraft = {
        id: seedId("cheque-replacement", charge.id, link),
        contractId: charge.contractId,
        number: String(replacementNumber++),
        bank: previous.bank,
        accountName: previous.accountName,
        amountBaisa: previous.amountBaisa,
        dueDate: addDays(previous.dueDate, 21),
        status: isLast ? "cleared" : "replaced",
        depositedAt: addDays(previous.dueDate, 23),
        clearedAt: isLast ? addDays(previous.dueDate, 25) : null,
        bouncedAt: isLast ? null : addDays(previous.dueDate, 26),
        bounceReason: isLast ? null : rng.pick(BOUNCE_REASONS),
        replacedBy: null,
        notes: `Replacement for cheque ${previous.number}`,
      }

      state.cheques.set(replacement.id, replacement)
      previous.replacedBy = replacement.id
      previous = replacement
    }

    // The charge was settled by the last cheque in the chain, not the first.
    charge.chequeId = previous.id
    charge.status = "paid"
    charge.paidBaisa = charge.amountBaisa
  })

  // Part-paid in cash after the tenant stopped their cheque.
  for (const { charge } of take(
    withCheque,
    2,
    (entry) => entry.daysPast >= 12 && entry.daysPast <= 70
  )) {
    const cheque = state.cheques.get(charge.chequeId as string)
    if (!cheque) continue
    cheque.status = "cancelled"
    cheque.depositedAt = null
    cheque.clearedAt = null
    cheque.notes = "Stopped by the tenant, part settled in cash"
    charge.status = "partially_paid"
    charge.paidBaisa = Math.round((charge.amountBaisa * 0.4) / 1000) * 1000
    charge.chequeId = null
  }
}

const emitLeaseRows = (ctx: DemoContext, state: LeaseState): void => {
  const { rng, orgId, staff } = ctx
  const receivers = staff.filter((member) => member.role !== "owner")

  for (const cheque of state.cheques.values()) {
    ctx.rows.cheques.push({
      id: cheque.id,
      org_id: orgId,
      contract_id: cheque.contractId,
      cheque_number: cheque.number,
      bank_name: cheque.bank,
      account_name: cheque.accountName,
      amount_baisa: cheque.amountBaisa,
      due_date: isoDate(cheque.dueDate),
      status: cheque.status,
      deposited_at: cheque.depositedAt ? isoStamp(cheque.depositedAt, 10, 15) : null,
      cleared_at: cheque.clearedAt ? isoStamp(cheque.clearedAt, 13, 5) : null,
      bounced_at: cheque.bouncedAt ? isoStamp(cheque.bouncedAt, 13, 40) : null,
      bounce_reason: cheque.bounceReason,
      replaced_by_cheque_id: cheque.replacedBy,
      // No image_url: the demo storage bucket holds no files, and a broken
      // thumbnail looks worse in a demo than an honest empty state.
      image_url: null,
      notes: cheque.notes,
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(addDays(cheque.dueDate, -30), 10, 0),
      updated_at: isoStamp(
        cheque.clearedAt ?? cheque.bouncedAt ?? cheque.depositedAt ?? cheque.dueDate,
        13,
        45
      ),
    })
  }

  for (const charge of state.charges) {
    ctx.rows.rent_charges.push({
      id: charge.id,
      org_id: orgId,
      contract_id: charge.contractId,
      due_date: isoDate(charge.dueDate),
      period_start: isoDate(charge.periodStart),
      period_end: isoDate(charge.periodEnd),
      amount_baisa: charge.amountBaisa,
      amount_paid_baisa: charge.paidBaisa,
      tax_baisa: 0,
      status: charge.status,
      cheque_id: charge.chequeId,
      notes: charge.notes,
      deleted_at: null,
      deleted_by: null,
      created_at: isoStamp(addDays(charge.dueDate, -30), 10, 5),
      updated_at: isoStamp(charge.dueDate, 10, 5),
    })
  }

  const payments = state.charges
    .filter((charge) => charge.paidBaisa > 0)
    .map((charge) => {
      const cheque = charge.chequeId ? state.cheques.get(charge.chequeId) : undefined
      const clearedByCheque = cheque?.status === "cleared"
      const receivedAt = clearedByCheque
        ? (cheque?.clearedAt as Date)
        : addDays(charge.dueDate, rng.int(0, 6))

      return {
        id: seedId("payment", charge.id),
        org_id: orgId,
        contract_id: charge.contractId,
        rent_charge_id: charge.id,
        cheque_id: clearedByCheque ? (cheque?.id ?? null) : null,
        amount_baisa: charge.paidBaisa,
        method: clearedByCheque
          ? "cheque"
          : rng.weighted([
              ["bank_transfer", 40],
              ["cash", 35],
              ["card", 15],
              ["online", 10],
            ] as const),
        // Store the cheque number alone: the payment method already says it is a
        // cheque (localised), so an English "Cheque " prefix here only leaks
        // English onto an Arabic receipt (§5).
        reference: clearedByCheque && cheque ? String(cheque.number) : null,
        gateway_session_id: null,
        gateway_status: null,
        receivedAt,
        received_at: isoStamp(receivedAt, 11, 20),
        received_by: rng.pick(receivers).id,
        // receipt_number is left null: the before-insert trigger assigns it
        // from org_settings so client code can never invent one (§14 rule 10).
        receipt_number: null,
        receipt_pdf_url: null,
        notes: null,
        deleted_at: null,
        deleted_by: null,
        created_at: isoStamp(receivedAt, 11, 20),
        updated_at: isoStamp(receivedAt, 11, 20),
      }
    })
    .sort(
      (a, b) =>
        a.receivedAt.getTime() - b.receivedAt.getTime() || a.id.localeCompare(b.id)
    )

  // Receipt numbers come out of the trigger in insert order, so payments are
  // written oldest first and MNR-0001 is genuinely the first receipt issued.
  for (const payment of payments) {
    const { receivedAt: _receivedAt, ...row } = payment
    ctx.rows.payments.push(row)

    // Its allocation to the charge it settled (0014). Each seeded payment maps
    // 1:1 to one charge for exactly its paid amount, so the allocation is that
    // single row — this is what lets a reversal (§8.16) un-apply a seeded payment
    // exactly, the same way a payment recorded through record_payment reverses.
    ctx.rows.payment_allocations.push({
      id: seedId("allocation", payment.id),
      org_id: payment.org_id,
      payment_id: payment.id,
      rent_charge_id: payment.rent_charge_id,
      amount_baisa: payment.amount_baisa,
      deleted_at: null,
      created_at: payment.created_at,
    })
  }
}
