"use client"

import { useLocale, useTranslations } from "next-intl"

import { FreeInk } from "@/components/motion/free-ink"
import { useCurrency, type CurrencyCode } from "@/lib/currency"
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"

/** What the programme pays per client, in OMR — the contractual currency (0072: a flat 50,000 baisa). */
const PER_CLIENT_OMR = 50

/* Arabic reads the amount with the currency's name, not its ISO code; OMR
   keeps the plain «ريال» of the original headline. */
const AR_NAMES: Record<CurrencyCode, string> = {
  OMR: "ريال",
  USD: "دولار",
  SAR: "ريال سعودي",
  AED: "درهم",
  QAR: "ريال قطري",
  KWD: "دينار كويتي",
  BHD: "دينار بحريني",
  GBP: "جنيه إسترليني",
}

/**
 * «Earn 50 OMR for every client!» with the amount hand-underlined in the
 * brand's signature stroke (founder, 2026-09-27), and spoken in whatever
 * currency the visitor picked. Converted amounts round DOWN to a whole
 * number, so the headline never promises more than the 50 OMR paid.
 */
export function ReferralHeadline() {
  const t = useTranslations("referral.hero")
  const locale = useLocale()
  const { code, convert } = useCurrency()
  const reduced = useReducedMotionSafe()

  const whole = code === "OMR" ? PER_CLIENT_OMR : Math.floor(Number(convert(PER_CLIENT_OMR)))
  const isArabic = locale === "ar"
  const amount = isArabic ? `${whole} ${AR_NAMES[code]}` : `${whole} ${code}`

  return t.rich("title", {
    amount,
    ink: (chunks) => (
      <FreeInk drawn reduced={reduced} delay={0.6} className="text-foreground [font-weight:inherit]">
        {chunks}
      </FreeInk>
    ),
  })
}
