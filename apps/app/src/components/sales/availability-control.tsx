"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { AVAILABILITY, type Availability } from "@/lib/sales/vocab"
import { cn } from "@/lib/utils"

import { setAvailability } from "./actions"

/** Sage, amber, rust: the three states as the website's grid draws them. */
export const AVAILABILITY_SWATCH: Record<Availability, string> = {
  available: "bg-[#5F8471] text-white",
  reserved: "bg-[#B0904F] text-white",
  sold: "bg-[#A5675C] text-white",
}

/**
 * A unit's availability, changed in place (0059). Every change is a logged
 * move — who, when, from what to what — and marking it sold takes the office's
 * own listing off the market, so nobody goes on selling it.
 */
export const AvailabilityControl = ({
  unitId,
  value,
  canEdit,
  locked,
}: {
  unitId: string
  value: Availability
  canEdit: boolean
  /** Sold through Lucent: it stays sold. */
  locked?: boolean
}) => {
  const t = useTranslations("sales.availability")
  const router = useRouter()
  const [current, setCurrent] = useState<Availability>(value)
  const [pending, start] = useTransition()

  const choose = (next: Availability) => {
    if (next === current || !canEdit || locked) return
    if (next === "sold" && !window.confirm(t("confirmSold"))) return
    const before = current
    setCurrent(next)
    start(async () => {
      const result = await setAvailability(unitId, next, null)
      if (!result.ok) {
        setCurrent(before)
        toast.error(t("failed"))
        return
      }
      toast.success(t("saved"))
      router.refresh()
    })
  }

  return (
    <div className="inline-flex gap-1 rounded-full bg-card p-1" role="radiogroup" aria-label={t("label")}>
      {AVAILABILITY.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={current === option}
          disabled={pending || !canEdit || locked}
          onClick={() => choose(option)}
          className={cn(
            "rounded-full px-3 py-1 text-sm font-medium transition-colors disabled:cursor-default",
            current === option ? AVAILABILITY_SWATCH[option] : "text-muted-foreground hover:bg-brand-wash"
          )}
        >
          {t(option)}
        </button>
      ))}
    </div>
  )
}
