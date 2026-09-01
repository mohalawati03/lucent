"use client"

import { useTranslations } from "next-intl"

import type { Locale } from "@/i18n/config"
import { BulkPill } from "@/components/shared/bulk-pill"
import { formatMoney } from "@/lib/format"

import { useChequeSelection } from "./selection-context"

/**
 * The selection affordance: when rows are checked it shows how many and their
 * running total, with one control to clear. It appears only once something is
 * selected, so an idle list stays calm (§12).
 *
 * Phase 6 moved it from a sticky bar at the top of the list into the shared
 * floating pill at the bottom centre of the viewport (`shared/bulk-pill.tsx`).
 * The old bar pushed the rows down as it appeared — checking a box moved the
 * next row out from under the cursor — and it scrolled away from the hand on a
 * long register. The pill stays the same distance from the cursor however far
 * down the office has read, and takes no layout space at all.
 *
 * ── BULK-ACTIONS SEAM (§8.2) ──────────────────────────────────────────────
 * Unchanged: the bulk-actions toolbar mounts in the {children} slot and reads
 * the SAME selection store through `useChequeSelection()`, calling `clear()`
 * after a successful batch. Everything here is display; no cheque is mutated
 * in this file.
 */
export const ChequeSelectionBar = ({
  locale,
  children,
}: {
  locale: Locale
  children?: React.ReactNode
}) => {
  const t = useTranslations("property.cheques")
  const { selected, count, clear } = useChequeSelection()

  if (count === 0) return null

  let totalBaisa = 0
  for (const cheque of selected.values()) totalBaisa += cheque.amountBaisa

  return (
    <BulkPill
      count={count}
      onClear={clear}
      label={t("selection.region")}
      summary={formatMoney(totalBaisa, locale)}
    >
      {children}
    </BulkPill>
  )
}
