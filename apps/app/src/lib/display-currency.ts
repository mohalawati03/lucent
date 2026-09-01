"use client"

import * as React from "react"

/**
 * The DISPLAY currency (founder note 75) — a view aid, never a ledger fact.
 *
 * The ledger is an integer of minor units against organizations.currency and
 * stays locked the moment money exists (0033); that is correct and untouched.
 * What the owner asked for is a way to SEE what a figure roughly means in
 * another currency, so this module carries indicative, fixed rates and a
 * per-device choice, and everything it produces is labelled indicative by the
 * surfaces that show it.
 *
 * The pattern is the marketing site's currency helper (apps/web/src/lib/
 * currency.ts): an external store over localStorage, hydration-safe because
 * the server snapshot is always "no conversion". Deliberately NO live-rate
 * fetch here — the workspace is an office tool behind auth, a silently
 * shifting rate on a money surface would demand provenance we cannot give,
 * and the GCC currencies this product actually meets are pegged, so the fixed
 * table is honest for its stated purpose: a rough preview.
 *
 * Stored in localStorage rather than on the users row: no users column exists
 * for it, and inventing one for a cosmetic preview would put a migration in
 * front of a view aid. The cost is that the choice is per browser, which the
 * settings card says out loud.
 */

/** The ledger codes (lib/settings/currency.ts) plus the two non-GCC currencies
 *  an Omani office is most often asked about. */
export const DISPLAY_CURRENCIES = [
  "OMR",
  "AED",
  "SAR",
  "QAR",
  "KWD",
  "BHD",
  "USD",
  "GBP",
] as const

export type DisplayCurrency = (typeof DISPLAY_CURRENCIES)[number]

/** ISO 4217 minor-unit exponents, for printing a converted figure honestly. */
export const DISPLAY_DECIMALS: Record<DisplayCurrency, number> = {
  OMR: 3,
  KWD: 3,
  BHD: 3,
  AED: 2,
  SAR: 2,
  QAR: 2,
  USD: 2,
  GBP: 2,
}

/**
 * OMR → currency, the same figures the marketing site falls back to. The GCC
 * pegs are fixed by policy; USD and GBP are indicative snapshots. Every
 * cross-rate is derived through OMR, which is exact for pegs and as indicative
 * as its inputs for the rest.
 */
const RATES_FROM_OMR: Record<DisplayCurrency, number> = {
  OMR: 1,
  USD: 2.6008,
  SAR: 9.753,
  AED: 9.5514,
  QAR: 9.4669,
  KWD: 0.7975,
  BHD: 0.978,
  GBP: 2.04,
}

const STORAGE_KEY = "lucent-display-currency"

export const isDisplayCurrency = (value: unknown): value is DisplayCurrency =>
  typeof value === "string" &&
  (DISPLAY_CURRENCIES as readonly string[]).includes(value)

/* ── the store ────────────────────────────────────────────────────────────── */

/** null = "show the ledger as it is", which is also the server snapshot. */
let choice: DisplayCurrency | null = null
let restored = false
const listeners = new Set<() => void>()

const restore = () => {
  if (restored || typeof window === "undefined") return
  restored = true
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (isDisplayCurrency(stored)) choice = stored
  } catch {
    /* storage unavailable — the ledger view stands */
  }
}

const subscribe = (callback: () => void) => {
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}

const getChoice = () => {
  restore()
  return choice
}

export function setDisplayCurrency(next: DisplayCurrency | null) {
  choice = next
  try {
    if (next === null) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, next)
  } catch {
    /* ignore — the in-memory choice still applies for this session */
  }
  for (const listener of listeners) listener()
}

/** The per-device display-currency choice; null means "ledger as recorded". */
export function useDisplayCurrency(): [
  DisplayCurrency | null,
  (next: DisplayCurrency | null) => void,
] {
  const value = React.useSyncExternalStore(subscribe, getChoice, () => null)
  return [value, setDisplayCurrency]
}

/* ── conversion, always labelled indicative by its callers ────────────────── */

/** Indicative units of `target` per one unit of `base`, or null when either
 *  code is unknown — a caller shows nothing rather than a wrong figure. */
export const indicativeRate = (
  base: string,
  target: DisplayCurrency
): number | null => {
  if (!isDisplayCurrency(base)) return null
  return RATES_FROM_OMR[target] / RATES_FROM_OMR[base]
}

/**
 * Ledger minor units → an indicative amount in `target` MAJOR units, or null
 * when the ledger code is not one this table knows. The maths is display-only:
 * nothing that comes out of here may be stored or summed back into a ledger.
 */
export const convertMinorIndicative = (
  minorUnits: number,
  base: string,
  baseExponent: number,
  target: DisplayCurrency
): number | null => {
  const rate = indicativeRate(base, target)
  if (rate === null || !Number.isFinite(minorUnits)) return null
  return (minorUnits / 10 ** baseExponent) * rate
}

/**
 * "USD 3,251.00" — Western digits in both languages (§5), the code as the
 * label the way an Omani invoice writes it, decimals per ISO 4217.
 */
export const formatDisplayAmount = (
  amount: number,
  code: DisplayCurrency
): string =>
  `${code} ${new Intl.NumberFormat("en-OM", {
    minimumFractionDigits: DISPLAY_DECIMALS[code],
    maximumFractionDigits: DISPLAY_DECIMALS[code],
  }).format(amount)}`
