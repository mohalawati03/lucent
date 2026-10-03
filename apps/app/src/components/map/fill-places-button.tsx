"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { MapPinnedIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

/**
 * Pins still without a governorate (captured while the geocoder was down, or
 * offline for long): name up to forty of them a press, a second apart.
 */
export function FillPlacesButton({ count }: { count: number }) {
  const t = useTranslations("admin.mapCoverage")
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [, startTransition] = useTransition()

  const run = async () => {
    setBusy(true)
    try {
      const res = await fetch("/admin/map/api/fill-places", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })
      const json = (await res.json().catch(() => ({}))) as { filled?: number; remaining?: number; error?: string }
      if (!res.ok) throw new Error(json.error)
      toast.success(t("filled", { filled: json.filled ?? 0, remaining: json.remaining ?? 0 }))
      startTransition(() => router.refresh())
    } catch {
      toast.error(t("fillFailed"))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button type="button" variant="secondary" onClick={() => void run()} loading={busy}>
      <MapPinnedIcon aria-hidden />
      {t("fill", { count })}
    </Button>
  )
}
