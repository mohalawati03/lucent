/**
 * The schedule generator: the heart of step 3 (§8.2, §8.3). Given a contract
 * (start, end, MONTHLY rent, payment frequency and, optionally, a cheque book to
 * draw against) it produces the two ledgers a contract implies:
 *
 *   - the full rent-charge ledger, one row per payment period across the term,
 *     which is what makes "who owes what" answerable (§8.3), and
 *   - the matching post-dated cheque schedule, one cheque per period, when the
 *     office was handed cheques (§8.2).
 *
 * It is a PURE function with no I/O and no app imports, so the form can call it
 * to preview "this generates 4 cheques and 12 rent charges" before anything is
 * written, the server action can call it again to produce the exact rows it
 * commits, and a vitest suite can pin the money math. Dates are computed in UTC
 * (see the note in packages/db/src/seed/dates.ts): a generator that read the
 * host timezone would produce an off-by-one rent schedule on a laptop in Muscat
 * versus in CI, and those are miserable bugs to chase.
 *
 * ── Money model, and the remainder policy (§7, §14 rule 2) ───────────────────
 *
 * rent_baisa is the MONTHLY rent, exactly as the seed and the rest of the app
 * treat it: a period covers rent_baisa x (months in the period). Periods tile
 * forward from start_date in whole calendar-month steps (monthly 1, quarterly 3,
 * semi_annual 6, annual 12), with end-of-month clamping so the 31st + 1 month is
 * the 28th, matching addMonths here and in the seed.
 *
 * Because periods tile in whole months, every FULL period bills an exact integer,
 * rent_baisa x months, whatever its day count. This is the seed's ground truth: a
 * full month period is one month's rent even when clamping makes the calendar span
 * 28, 30 or 31 days. The pricing therefore anchors its whole-month boundaries to
 * the contract's own monthly anniversaries, addMonths(start, k), NOT to a re-count
 * from each period's (possibly clamped) start. Re-counting from a clamped start is
 * exactly the bug this replaced: an interior period [28 Feb .. 29 Mar] of a Jan-30
 * contract measured one whole month (28 Feb -> 28 Mar) plus a spurious two-day
 * stub and billed 441.774 instead of 415.000. Anchored to the anniversaries the
 * same period spans anniversary 1 (28 Feb) to anniversary 2 (30 Mar) exactly, so
 * it is one whole month, no stub, no invented baisa.
 *
 * Only a genuinely PARTIAL final period is ever short. When a term is not a whole
 * number of periods (a 14-month contract billed quarterly) the final period bills
 * its whole anchored months, rent_baisa x remaining_months, still exact. When a
 * term does not even land on a whole month, because the office typed an end date
 * mid-month, the final period bills its whole anchored months plus a day-prorated
 * stub for the leftover days:
 *
 *     stub_baisa = round(rent_baisa x stub_days / days_in_that_anniversary_month)
 *
 * That single rounding is the ONLY place a sub-baisa fraction is ever resolved,
 * and it lands entirely on the last charge. No baisa is created or destroyed
 * anywhere else: sum(period amounts) is exactly the sum of what each period
 * genuinely owes. This is the documented remainder policy: whole-month periods
 * are exact, and the last period carries the one rounding a mid-month stub can
 * introduce.
 *
 * Cheque amounts mirror their period's charge amount to the baisa, so the cheque
 * run reconciles to the same total as the rent ledger. Cheque numbers are the
 * office's own: the first number is given, and each later period takes the next
 * number in the book (first + i). The generator never invents a number for a run
 * the office did not hand over: no cheque book, no cheques.
 */

export type PaymentFrequency = "monthly" | "quarterly" | "semi_annual" | "annual"

export const MONTHS_PER_PERIOD: Record<PaymentFrequency, number> = {
  monthly: 1,
  quarterly: 3,
  semi_annual: 6,
  annual: 12,
}

/** The cheque book the office handed over, or null when the tenant pays by transfer. */
export type ChequeOptions = {
  bankName: string | null
  accountName: string | null
  /** The first cheque number in the run; later periods take first + i. */
  firstChequeNumber: string
}

/**
 * The engine's own input, all money in baisa. The public form-facing input
 * (ScheduleInput, with paymentFrequency/chequePlan) lives in ./types and is
 * mapped onto this by preview.ts and commit.ts; keeping the engine's vocabulary
 * separate stops the two "inputs" colliding in the adapter modules.
 */
export type GenerateInput = {
  /** Contract start, inclusive, "YYYY-MM-DD". */
  startDate: string
  /** Contract end, inclusive last day of occupancy, "YYYY-MM-DD". */
  endDate: string
  /** The MONTHLY rent in integer baisa. A period bills this x months-in-period. */
  rentBaisa: number
  frequency: PaymentFrequency
  cheque: ChequeOptions | null
}

export type GeneratedCharge = {
  index: number
  periodStart: string
  periodEnd: string
  dueDate: string
  amountBaisa: number
  /** Index into `cheques`, or null when this period has no cheque behind it. */
  chequeIndex: number | null
}

export type GeneratedCheque = {
  index: number
  chequeNumber: string
  bankName: string | null
  accountName: string | null
  amountBaisa: number
  dueDate: string
  /** Index into `charges`: the period this cheque covers, always 1:1. */
  chargeIndex: number
}

export type GeneratedSchedule = {
  charges: GeneratedCharge[]
  cheques: GeneratedCheque[]
  /** sum(charge.amountBaisa); equals sum(cheque.amountBaisa) when cheques are on. */
  totalBaisa: number
  periodCount: number
  chequeCount: number
}

// ── UTC date arithmetic, local to keep this module dependency-free ────────────

const DAY_MS = 86_400_000

const parseIso = (value: string): Date => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) throw new RangeError(`not a YYYY-MM-DD date: ${value}`)
  const [, y, m, d] = match
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)))
  if (
    date.getUTCFullYear() !== Number(y) ||
    date.getUTCMonth() !== Number(m) - 1 ||
    date.getUTCDate() !== Number(d)
  ) {
    throw new RangeError(`not a real calendar date: ${value}`)
  }
  return date
}

const toIso = (date: Date): string => date.toISOString().slice(0, 10)

const addDays = (date: Date, days: number): Date =>
  new Date(date.getTime() + days * DAY_MS)

/** Clamps to the last day of the target month, so 31 Jan + 1 month is 28 Feb. */
const addMonths = (date: Date, months: number): Date => {
  const year = date.getUTCFullYear()
  const month = date.getUTCMonth() + months
  const day = date.getUTCDate()
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, month, Math.min(day, lastDay)))
}

const daysBetween = (from: Date, to: Date): number =>
  Math.round((to.getTime() - from.getTime()) / DAY_MS)

/**
 * The office's next cheque number. Cheque numbers are the digits printed on the
 * book, so the trailing digit run is incremented and its zero-padding width
 * preserved ("000045" + 1 is "000046"); a value that overflows its width simply
 * grows ("998" + 3 is "1001"). BigInt keeps a long serial exact. Any leading
 * non-digit part (a rare "A-100" style) is carried through untouched.
 */
export const chequeNumberAt = (first: string, offset: number): string => {
  const match = /^(.*?)(\d+)$/.exec(first)
  if (!match) return first
  const [, prefix, digits] = match
  const next = (BigInt(digits) + BigInt(offset)).toString()
  const padded = next.length < digits.length ? next.padStart(digits.length, "0") : next
  return prefix + padded
}

/**
 * Amount owed for a period that runs [periodStart, periodEndExclusive), where
 * periodStart is addMonths(start, baseMonths). Whole months are counted along
 * the contract's OWN monthly anniversaries, addMonths(start, baseMonths + k),
 * never re-derived from periodStart: addMonths does not round-trip through a
 * clamped date (addMonths(Jan30, 2) is Mar30, but addMonths(addMonths(Jan30, 1),
 * 1) is Mar28), so re-counting would invent a stub on interior end-of-month
 * periods. Anchored to the anniversaries, a full period lands exactly on
 * addMonths(start, baseMonths + maxMonths) and bills the exact integer
 * rent x maxMonths; only a genuinely short final period leaves a day-prorated
 * stub, and that stub is the sole rounding in the schedule.
 */
const periodAmountBaisa = (
  rentBaisa: number,
  start: Date,
  baseMonths: number,
  periodEndExclusive: Date,
  maxMonths: number
): number => {
  // Whole anniversary-months from the period's start that stay inside the period.
  let whole = 0
  while (
    whole < maxMonths &&
    addMonths(start, baseMonths + whole + 1) <= periodEndExclusive
  ) {
    whole += 1
  }
  const afterWhole = addMonths(start, baseMonths + whole)
  const stubDays = daysBetween(afterWhole, periodEndExclusive)
  if (stubDays <= 0) return rentBaisa * whole
  // The month the stub is a fraction of is the next anniversary-month, so its
  // length is measured between the same anchored boundaries.
  const monthDays = daysBetween(afterWhole, addMonths(start, baseMonths + whole + 1))
  const stub = Math.round((rentBaisa * stubDays) / monthDays)
  return rentBaisa * whole + stub
}

/**
 * The full schedule a contract implies. Throws RangeError on inputs the contract
 * table would reject anyway (end not after start, a non-integer or negative
 * rent), so a caller that skipped Zod still cannot mint a nonsense ledger.
 */
export const generateSchedule = (input: GenerateInput): GeneratedSchedule => {
  const start = parseIso(input.startDate)
  const end = parseIso(input.endDate)
  if (!(end > start)) {
    throw new RangeError("end_date must be after start_date")
  }
  const { rentBaisa } = input
  if (!Number.isInteger(rentBaisa) || rentBaisa < 0) {
    throw new RangeError("rentBaisa must be a non-negative integer")
  }

  const months = MONTHS_PER_PERIOD[input.frequency]
  // end_date is the inclusive last day, so the term runs up to, not including,
  // the day after it.
  const endExclusive = addDays(end, 1)

  // Phase 1: the raw period boundaries, tiling forward in `months` steps until
  // the term is covered. `baseMonths` (i * months) is the period's offset from
  // start in whole months; pricing anchors its month boundaries to it so a
  // clamped end-of-month start never re-counts into a spurious stub.
  const bounds: { periodStart: Date; baseMonths: number; periodEndExclusive: Date }[] = []
  for (let i = 0; ; i += 1) {
    const baseMonths = i * months
    const periodStart = addMonths(start, baseMonths)
    if (periodStart >= endExclusive) break
    const nominalEnd = addMonths(start, baseMonths + months)
    const periodEndExclusive = nominalEnd < endExclusive ? nominalEnd : endExclusive
    bounds.push({ periodStart, baseMonths, periodEndExclusive })
  }

  // Phase 2: a trailing boundary that lands exactly one day before the previous
  // period's next step would be a single-day period, and rent_charges forbids
  // period_end = period_start (its CHECK is strict). Fold that lone day into the
  // period before it so the ledger never carries a zero-width row.
  if (bounds.length >= 2) {
    const last = bounds[bounds.length - 1]
    if (daysBetween(last.periodStart, last.periodEndExclusive) <= 1) {
      bounds[bounds.length - 2].periodEndExclusive = last.periodEndExclusive
      bounds.pop()
    }
  }

  // Phase 3: amounts, cheques and the emitted rows.
  const charges: GeneratedCharge[] = []
  const cheques: GeneratedCheque[] = []

  bounds.forEach(({ periodStart, baseMonths, periodEndExclusive }, index) => {
    const amountBaisa = periodAmountBaisa(
      rentBaisa,
      start,
      baseMonths,
      periodEndExclusive,
      months
    )
    const periodEnd = addDays(periodEndExclusive, -1)
    const dueDate = periodStart

    let chequeIndex: number | null = null
    // A cheque must clear a positive amount (the cheques CHECK is amount > 0), so
    // a degenerate zero-baisa period carries no cheque.
    if (input.cheque && amountBaisa > 0) {
      chequeIndex = cheques.length
      cheques.push({
        index: chequeIndex,
        chequeNumber: chequeNumberAt(input.cheque.firstChequeNumber, index),
        bankName: input.cheque.bankName,
        accountName: input.cheque.accountName,
        amountBaisa,
        dueDate: toIso(dueDate),
        chargeIndex: index,
      })
    }

    charges.push({
      index,
      periodStart: toIso(periodStart),
      periodEnd: toIso(periodEnd),
      dueDate: toIso(dueDate),
      amountBaisa,
      chequeIndex,
    })
  })

  const totalBaisa = charges.reduce((sum, charge) => sum + charge.amountBaisa, 0)

  return {
    charges,
    cheques,
    totalBaisa,
    periodCount: charges.length,
    chequeCount: cheques.length,
  }
}

/**
 * The day rent starts (0056): the day after a rent-free fit-out ends, or the
 * lease's own start when there is none. The preview and the commit both read
 * it, so the schedule shown is the schedule written. A fit-out date that is not
 * a real date, or falls before the start, is ignored rather than trusted (the
 * schema and contracts_fit_out_within_term refuse it on save).
 */
export const rentStartDate = (
  startDate: string,
  fitOutUntil: string | null | undefined
): string => {
  if (!fitOutUntil || fitOutUntil < startDate) return startDate
  try {
    return toIso(addDays(parseIso(fitOutUntil), 1))
  } catch {
    return startDate
  }
}
