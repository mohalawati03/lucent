"use client"

import * as React from "react"

/**
 * Currency selection + live conversion for displayed prices. Base prices are
 * always OMR (the contractual billing currency); the visitor picks a display
 * currency (default OMR since the Oct 2026 spec put the site in Oman's own
 * currency; it was USD). Live rates come from open.er-api.com (no key,
 * CORS-open, daily refresh) with pegged-rate fallbacks so prices are always
 * sensible offline. External-store pattern: hydration-safe (server snapshot
 * = OMR + fallbacks) and free of setState-in-effect.
 */

export const CURRENCIES = [
  { code: "OMR", flag: "🇴🇲", decimals: 3 },
  { code: "USD", flag: "🇺🇸", decimals: 2 },
  { code: "SAR", flag: "🇸🇦", decimals: 2 },
  { code: "AED", flag: "🇦🇪", decimals: 2 },
  { code: "QAR", flag: "🇶🇦", decimals: 2 },
  { code: "KWD", flag: "🇰🇼", decimals: 3 },
  { code: "BHD", flag: "🇧🇭", decimals: 3 },
  { code: "GBP", flag: "🇬🇧", decimals: 2 },
] as const

export type CurrencyCode = (typeof CURRENCIES)[number]["code"]

/** OMR → currency. The GCC pegs are fixed; USD/GBP values are fallbacks. */
const FALLBACK_RATES: Record<CurrencyCode, number> = {
  OMR: 1,
  USD: 2.6008,
  SAR: 9.753,
  AED: 9.5514,
  QAR: 9.4669,
  KWD: 0.7975,
  BHD: 0.978,
  GBP: 2.04,
}

const STORAGE_CURRENCY = "lucent-currency"
const STORAGE_RATES = "lucent-rates"
const RATES_TTL_MS = 12 * 60 * 60 * 1000
const DEFAULT_CODE: CurrencyCode = "OMR"

let currency: CurrencyCode = DEFAULT_CODE
let rates: Record<CurrencyCode, number> = FALLBACK_RATES
let restored = false
let fetchStarted = false
const listeners = new Set<() => void>()

const isCode = (value: unknown): value is CurrencyCode =>
  CURRENCIES.some((entry) => entry.code === value)

const emit = () => {
  for (const listener of listeners) listener()
}

function restore() {
  if (restored || typeof window === "undefined") return
  restored = true
  try {
    const stored = localStorage.getItem(STORAGE_CURRENCY)
    if (isCode(stored)) currency = stored
    const cached = JSON.parse(localStorage.getItem(STORAGE_RATES) ?? "null")
    if (cached?.rates && Date.now() - cached.ts < RATES_TTL_MS) {
      rates = { ...FALLBACK_RATES, ...cached.rates }
    }
  } catch {
    /* storage unavailable — fallbacks stand */
  }
}

const subscribe = (callback: () => void) => {
  listeners.add(callback)
  return () => listeners.delete(callback)
}
const getCurrency = () => {
  restore()
  return currency
}
const getRates = () => {
  restore()
  return rates
}

export function setCurrency(code: CurrencyCode) {
  currency = code
  try {
    localStorage.setItem(STORAGE_CURRENCY, code)
  } catch {
    /* ignore */
  }
  emit()
}

function ensureLiveRates() {
  if (fetchStarted) return
  fetchStarted = true
  restore()
  try {
    const cached = JSON.parse(localStorage.getItem(STORAGE_RATES) ?? "null")
    if (cached?.rates && Date.now() - cached.ts < RATES_TTL_MS) return
  } catch {
    /* fall through to fetch */
  }
  fetch("https://open.er-api.com/v6/latest/OMR")
    .then((response) => response.json())
    .then((json) => {
      if (json?.result !== "success" || !json.rates) return
      const fresh: Partial<Record<CurrencyCode, number>> = {}
      for (const { code } of CURRENCIES) {
        if (typeof json.rates[code] === "number") fresh[code] = json.rates[code]
      }
      rates = { ...FALLBACK_RATES, ...fresh }
      try {
        localStorage.setItem(STORAGE_RATES, JSON.stringify({ ts: Date.now(), rates: fresh }))
      } catch {
        /* ignore */
      }
      emit()
    })
    .catch(() => {
      /* offline — fallbacks stand */
    })
}

export function useCurrency() {
  const code = React.useSyncExternalStore(subscribe, getCurrency, () => DEFAULT_CODE)
  const currentRates = React.useSyncExternalStore(subscribe, getRates, () => FALLBACK_RATES)
  React.useEffect(() => {
    ensureLiveRates()
  }, [])

  const entry = CURRENCIES.find((candidate) => candidate.code === code) ?? CURRENCIES[0]

  const convert = React.useCallback(
    (amountOmr: number) =>
      (amountOmr * (currentRates[code] ?? FALLBACK_RATES[code])).toFixed(entry.decimals),
    [code, currentRates, entry.decimals]
  )
  const format = React.useCallback(
    (amountOmr: number) => `${convert(amountOmr)} ${code}`,
    [convert, code]
  )

  return { code, flag: entry.flag, convert, format }
}
