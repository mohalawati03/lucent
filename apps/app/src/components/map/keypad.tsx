"use client"

import { useTranslations } from "next-intl"
import { DeleteIcon } from "lucide-react"

import { cn } from "@/lib/utils"

/** "99445566" → "9944 5566": the way an Omani number is read off a sign. */
export const groupPhone = (digits: string) => (digits.length > 4 ? `${digits.slice(0, 4)} ${digits.slice(4)}` : digits)

/**
 * The number on the sign, typed without the phone's keyboard (founder brief
 * §3: "no keyboard"): twelve big keys, a thumb's width each. Digits always run
 * left to right, as on every phone keypad, in Arabic too.
 */
export function Keypad({
  value,
  onChange,
  max = 8,
  className,
}: {
  value: string
  onChange: (digits: string) => void
  max?: number
  className?: string
}) {
  const t = useTranslations("admin.map.keypad")
  const press = (d: string) => {
    if (value.length < max) onChange(value + d)
  }
  const key =
    "flex h-14 items-center justify-center rounded-2xl bg-muted text-2xl font-medium tabular-nums text-foreground active:bg-border select-none"

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <output
        dir="ltr"
        aria-live="polite"
        aria-label={t("number")}
        className={cn(
          "flex h-14 items-center justify-center rounded-2xl border border-border text-3xl font-semibold tracking-wider tabular-nums",
          value.length === 0 && "text-muted-foreground"
        )}
      >
        {value.length > 0 ? groupPhone(value) : "•••• ••••"}
      </output>
      <div dir="ltr" className="grid grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button key={d} type="button" className={key} onClick={() => press(d)}>
            {d}
          </button>
        ))}
        <button
          type="button"
          className={cn(key, "text-base text-muted-foreground")}
          onClick={() => onChange("")}
          aria-label={t("clear")}
        >
          {t("clear")}
        </button>
        <button type="button" className={key} onClick={() => press("0")}>
          0
        </button>
        <button type="button" className={key} onClick={() => onChange(value.slice(0, -1))} aria-label={t("backspace")}>
          <DeleteIcon className="size-6" aria-hidden />
        </button>
      </div>
    </div>
  )
}
