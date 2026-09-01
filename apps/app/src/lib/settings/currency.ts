import type { SupabaseClient } from "@supabase/supabase-js"

/**
 * The ledger currency (§7, §8.12) — the six GCC codes the `currency_code` enum
 * admits, their ISO 4217 minor-unit exponents, and the emptiness probe that
 * decides whether an office may still choose.
 *
 * Money in this system is an INTEGER of minor units held against
 * organizations.currency + currency_exponent. The integer carries no currency
 * of its own, so relabelling the organisation row after anything has been
 * recorded silently restates every historical figure. That is the whole reason
 * the change is gated rather than offered freely, and the reason the exponent
 * below is a fixed table rather than something an office types.
 *
 * The authority is public.set_org_currency() in migration 0033, which re-runs
 * the same emptiness test inside the writing transaction. Everything here is
 * for deciding what the FORM shows.
 */

export const CURRENCY_CODES = ["OMR", "AED", "SAR", "QAR", "KWD", "BHD"] as const

export type CurrencyCode = (typeof CURRENCY_CODES)[number]

export const isCurrencyCode = (value: unknown): value is CurrencyCode =>
  typeof value === "string" && (CURRENCY_CODES as readonly string[]).includes(value)

/**
 * ISO 4217 minor units. Kept in step with the CASE inside set_org_currency():
 * the database derives the exponent itself and never takes it from the client,
 * so this copy is only ever used to PREDICT what the database will store.
 */
export const CURRENCY_EXPONENTS: Record<CurrencyCode, number> = {
  OMR: 3,
  KWD: 3,
  BHD: 3,
  AED: 2,
  SAR: 2,
  QAR: 2,
}

export const currencyExponent = (code: string | null | undefined): number =>
  isCurrencyCode(code) ? CURRENCY_EXPONENTS[code] : 3

/**
 * The tables whose rows make the currency label load-bearing, in the same order
 * and with the same meaning as public.org_has_money_records() in 0033. Kept as
 * data rather than nine hand-written queries so the two lists can be read side
 * by side.
 *
 * `amountColumns` marks the two tables where a ROW is not itself a money record:
 * a unit or a contract captured during setup with no price on it yet says
 * nothing about currency, and treating it as money would lock the setting for
 * the very office this exists for.
 *
 * The predicate mirrors 0033 exactly, and both halves of that matter:
 *
 *   - a contract counts on `rent_baisa <> 0 OR deposit_baisa <> 0`. This list
 *     used to test rent alone, so a contract entered as deposit-only read as
 *     "no money here" — the form would offer the currency edit and
 *     set_org_currency() would then refuse it, which is the one thing a settings
 *     screen must never do.
 *   - the test is `<> 0`, not `> 0`, because that is what the function says.
 *     Today the columns carry `>= 0` check constraints so the two agree; the
 *     point is that this file does not get to decide that.
 */
const MONEY_TABLES = [
  { table: "payments" },
  { table: "payment_allocations" },
  { table: "payment_submissions" },
  { table: "rent_charges" },
  { table: "cheques" },
  { table: "expenses" },
  { table: "utility_bills" },
  { table: "contracts", amountColumns: ["rent_baisa", "deposit_baisa"] },
  { table: "units", amountColumns: ["market_rent_baisa"] },
] as const

/**
 * Has this office recorded anything whose meaning depends on the currency?
 *
 * Asked through the CALLER'S OWN session, so every probe is RLS-scoped and can
 * never see another office. head + count is a cheap existence probe: no rows
 * cross the wire, only a count, and `limit 1` stops the planner counting past
 * the first hit.
 *
 * A probe that ERRORS is treated as "money exists". Failing closed is the only
 * safe default here: the cost of a false lock is an owner who has to ask, and
 * the cost of a false unlock is a ledger relabelled under itself.
 */
export const orgHasMoneyRecords = async (
  supabase: SupabaseClient
): Promise<boolean> => {
  const probes = await Promise.all(
    MONEY_TABLES.map(async (spec) => {
      let query = supabase
        .from(spec.table)
        .select("id", { head: true, count: "exact" })
        .limit(1)
      if ("amountColumns" in spec) {
        // `coalesce(col, 0) <> 0` in 0033; PostgREST's neq leaves NULL rows out
        // of the match, which is the same answer.
        query = query.or(spec.amountColumns.map((column) => `${column}.neq.0`).join(","))
      }

      const { count, error } = await query
      if (error) {
        console.error("[settings:currency-probe]", spec.table, error.message)
        return true
      }
      return (count ?? 0) > 0
    })
  )

  return probes.some(Boolean)
}
