"use client"

import { useState } from "react"
import Link from "next/link"
import { useLocale, useTranslations } from "next-intl"
import { MapPinIcon } from "lucide-react"
import { toast } from "sonner"

import { EmptyState } from "@/components/shared/empty-state"
import { Button } from "@/components/ui/button"
import type { Locale } from "@/i18n/config"
import { formatDate, formatNumber } from "@/lib/format"
import type { BuildingKind } from "@/lib/map/types"

export type ResearchRow = {
  id: string
  lat: number
  lng: number
  name: string | null
  kind: BuildingKind
  units: number | null
  floors: number | null
  governorate: string | null
  wilayat: string | null
  area: string | null
  address_note: string | null
  sign_present: boolean | null
  created_at: string
}

/** One Heather pin, with a box for the number once it is found. */
function Row({ row, onDone }: { row: ResearchRow; onDone: (id: string) => void }) {
  const t = useTranslations("admin.mapResearch")
  const tm = useTranslations("admin.map")
  const locale = useLocale() as Locale
  const [phone, setPhone] = useState("")
  const [busy, setBusy] = useState(false)

  const save = async () => {
    const digits = phone.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, "")
    if (digits.length < 8) {
      toast.error(t("tooShort"))
      return
    }
    setBusy(true)
    try {
      const res = await fetch("/admin/map/api/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "building", id: row.id, patch: { sign_phone: digits } }),
      })
      if (!res.ok) throw new Error(String(res.status))
      toast.success(t("saved"))
      onDone(row.id)
    } catch {
      toast.error(t("failed"))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="flex flex-col gap-3 rounded-[1.25rem] border border-border bg-card p-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {row.name || tm("detail.unnamed")}
          <span className="text-muted-foreground"> · {tm(`kind.${row.kind}`)}</span>
        </p>
        <p className="text-sm text-muted-foreground">
          {[
            row.units ? tm("detail.unitsShort", { n: formatNumber(row.units, locale, 0) }) : t("unitsUnknown"),
            row.floors ? tm("detail.floorsShort", { n: row.floors }) : null,
            [row.area, row.wilayat].filter(Boolean).join(", ") || null,
            formatDate(row.created_at, locale),
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {row.address_note && <p className="pt-1 text-sm">{row.address_note}</p>}
      </div>
      <div className="flex items-center gap-2">
        <input
          dir="ltr"
          inputMode="numeric"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void save()
          }}
          placeholder="9XXX XXXX"
          aria-label={tm("fields.sign_phone")}
          className="h-11 w-36 rounded-xl border border-input bg-card px-3 text-[15px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button type="button" onClick={() => void save()} loading={busy}>
          {t("add")}
        </Button>
        <Button type="button" variant="secondary" size="icon" asChild>
          <Link href={`/admin/map?pin=${row.id}&lat=${row.lat}&lng=${row.lng}`} aria-label={t("openOnMap")}>
            <MapPinIcon aria-hidden />
          </Link>
        </Button>
      </div>
    </li>
  )
}

export function ResearchList({ rows: initial }: { rows: ResearchRow[] }) {
  const t = useTranslations("admin.mapResearch")
  const locale = useLocale() as Locale
  const [rows, setRows] = useState(initial)

  if (rows.length === 0) return <EmptyState title={t("emptyTitle")} body={t("emptyBody")} />

  const units = rows.reduce((sum, r) => sum + (r.units ?? 0), 0)
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {t("summary", { count: formatNumber(rows.length, locale, 0), units: formatNumber(units, locale, 0) })}
      </p>
      <ol className="flex flex-col gap-2">
        {rows.map((r) => (
          <Row key={r.id} row={r} onDone={(id) => setRows((all) => all.filter((x) => x.id !== id))} />
        ))}
      </ol>
    </div>
  )
}
