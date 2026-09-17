/**
 * Unit-sale arithmetic (step: unit sales, Phase 1). A dependency-free, integer-
 * baisa module, the same shape as the billing and contract-schedule mirrors
 * beside it (../billing/pricing.ts, ../contracts/generate.ts): no imports, no
 * I/O and no Date.now, so the form can preview a sale's yield and instalment
 * plan before anything is written and a vitest suite can pin the money math.
 *
 * ── money model (§7) ─────────────────────────────────────────────────────────
 *
 * Every amount is bigint-safe integer baisa (1 OMR = 1000 baisa), never a float.
 * The two RATIO figures — years-equivalent and gross yield — are the one place a
 * non-integer appears, and they are exponent-safe by construction: a baisa over
 * a baisa cancels the 1000 factor, so salePrice/annualRent is the same number
 * whether the figures are held in baisa or in OMR. The instalment split does all
 * of its arithmetic in baisa and folds the rounding remainder onto the LAST row,
 * exactly as ../contracts/generate.ts does for the rent schedule, so the rows
 * always sum back to the financed amount to the baisa.
 *
 * This module mirrors 0044_unit_sales.sql where they overlap: the instalment
 * rows it produces are what public.generate_sale_installments(p_listing_id,
 * p_installments jsonb) stores verbatim (seq / due_date / amount_baisa), and the
 * SQL invents no figure of its own — the split MATH stays here, unit-tested, and
 * the RPC only writes the rows it produced.
 */

export type PriceToRentInput = {
  /** The unit's sale price, integer baisa. */
  salePriceBaisa: number
  /** A full year's rent for the same unit, integer baisa. */
  annualRentBaisa: number
}

export type PriceToRent = {
  /**
   * How many years of rent the sale price equals: salePrice / annualRent. The
   * price-to-rent multiple an investor reads first. Zero when the annual rent is
   * unknown (a division that has no answer, reported as 0 rather than Infinity).
   */
  yearsEquivalent: number
  /**
   * Gross rental yield as a percentage: annualRent / salePrice * 100. Zero when
   * the sale price is not yet a positive figure.
   */
  grossYieldPct: number
}

/**
 * The two ratios that turn a sale price and a rent into an investor's view of
 * the deal. Both are pure quotients of baisa, so the 1000 exponent cancels and
 * the answer is the same in baisa or OMR. Guards keep a zero denominator from
 * producing Infinity or NaN: a missing annual rent yields no multiple, and a
 * missing sale price yields no yield.
 */
export const priceToRent = ({
  salePriceBaisa,
  annualRentBaisa,
}: PriceToRentInput): PriceToRent => {
  const yearsEquivalent =
    annualRentBaisa > 0 ? salePriceBaisa / annualRentBaisa : 0
  const grossYieldPct =
    salePriceBaisa > 0 ? (annualRentBaisa / salePriceBaisa) * 100 : 0
  return { yearsEquivalent, grossYieldPct }
}

/**
 * A full year's rent from a monthly figure: monthly x 12, in baisa. A plain
 * product of integers, so it stays exact and never invents a sub-baisa fraction.
 */
export const annualRentFromMonthly = (monthlyBaisa: number): number =>
  Math.trunc(monthlyBaisa) * 12

export type InstallmentPlanInput = {
  /** The agreed sale price, integer baisa. */
  salePriceBaisa: number
  /** Paid up front at signing, integer baisa. The rest is financed. */
  downPaymentBaisa: number
  /** How many equal monthly instalments the financed amount is split into. */
  months: number
  /** The sale date, "YYYY-MM-DD"; instalment 1 falls one whole month after it. */
  startDate: string
}

export type InstallmentRow = {
  /** 1-based position in the plan. */
  seq: number
  /** When this instalment is due, "YYYY-MM-DD". */
  dueDate: string
  /** The baisa owed on this instalment. */
  amountBaisa: number
}

export type InstallmentPlan = {
  rows: InstallmentRow[]
  /**
   * The even monthly figure every row but the last carries: floor(financed /
   * months). The last row carries this plus the rounding remainder, so the plan
   * ties out to the financed amount exactly.
   */
  monthlyBaisa: number
}

// ── UTC date arithmetic, local so this module stays dependency-free ───────────
// The same clamp-to-month-end tiling ../contracts/generate.ts uses: a generator
// that read the host timezone would tile a different plan on a laptop in Muscat
// than in CI.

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

/** Clamps to the last day of the target month, so 31 Jan + 1 month is 28 Feb. */
const addMonths = (date: Date, months: number): Date => {
  const year = date.getUTCFullYear()
  const month = date.getUTCMonth() + months
  const day = date.getUTCDate()
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, month, Math.min(day, lastDay)))
}

/**
 * The financed amount (salePrice - downPayment) split into `months` equal
 * monthly instalments, with the remainder folded onto the LAST row so
 * sum(rows) equals the financed amount to the baisa. Instalment k is due on the
 * kth monthly anniversary of the sale date (down payment sits at the sale date
 * itself, so the first instalment lands one whole month later), tiled in whole
 * calendar-month steps with end-of-month clamping.
 *
 * Throws RangeError on inputs the caller should have rejected — a non-positive
 * month count, a non-integer amount, or a down payment above the price — so a
 * caller that skipped validation still cannot mint a nonsense plan.
 */
export const generateInstallmentPlan = ({
  salePriceBaisa,
  downPaymentBaisa,
  months,
  startDate,
}: InstallmentPlanInput): InstallmentPlan => {
  if (!Number.isInteger(salePriceBaisa) || salePriceBaisa < 0) {
    throw new RangeError("salePriceBaisa must be a non-negative integer")
  }
  if (!Number.isInteger(downPaymentBaisa) || downPaymentBaisa < 0) {
    throw new RangeError("downPaymentBaisa must be a non-negative integer")
  }
  if (downPaymentBaisa > salePriceBaisa) {
    throw new RangeError("downPaymentBaisa cannot exceed salePriceBaisa")
  }
  if (!Number.isInteger(months) || months <= 0) {
    throw new RangeError("months must be a positive integer")
  }

  const start = parseIso(startDate)
  const financedBaisa = salePriceBaisa - downPaymentBaisa
  // Every installment must carry at least one baisa: the SQL side checks
  // amount_baisa > 0, and a financed amount smaller than the term would floor
  // the even rows to zero. A sale settled in full at signing simply has no
  // plan to generate — the caller must not ask for one.
  if (financedBaisa < months) {
    throw new RangeError("financed amount must be at least one baisa per installment")
  }
  // Floor the even figure; the remainder is what the last row absorbs. No baisa
  // is created or destroyed: (months - 1) x monthly + (monthly + remainder) is
  // exactly the financed amount.
  const monthlyBaisa = Math.floor(financedBaisa / months)
  const remainder = financedBaisa - monthlyBaisa * months

  const rows: InstallmentRow[] = []
  for (let i = 0; i < months; i += 1) {
    const isLast = i === months - 1
    rows.push({
      seq: i + 1,
      dueDate: toIso(addMonths(start, i + 1)),
      amountBaisa: isLast ? monthlyBaisa + remainder : monthlyBaisa,
    })
  }

  return { rows, monthlyBaisa }
}
