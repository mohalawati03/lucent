"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { setBuildingSaleEnabled } from "@/components/property/buildings/actions"
import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { ToggleField } from "@/components/ui/toggle"

/**
 * The per-building "allow selling individual units" switch (step: unit sales).
 * A live setting, not a form field — thrown and it takes effect — so it is a
 * ToggleField, not a checkbox behind a Save. Owner/manager only, so it is
 * rendered only in a manager-gated tree; the action re-checks the role.
 *
 * It reflects the pending write optimistically and rolls back on refusal, and it
 * says plainly when the sale side is not deployed yet (pre-0044) rather than
 * failing silently.
 */
export const BuildingSaleToggle = ({
  buildingId,
  enabled,
}: {
  buildingId: string
  enabled: boolean
}) => {
  const t = useTranslations("property.sales.buildingToggle")
  const router = useRouter()
  const [on, setOn] = useState(enabled)
  const [pending, start] = useTransition()

  const onChange = (next: boolean) => {
    setOn(next)
    start(async () => {
      const result = await setBuildingSaleEnabled(buildingId, next)
      if (result.ok) {
        toast.success(next ? t("enabledToast") : t("disabledToast"))
        router.refresh()
        return
      }
      // Roll the switch back to where it was, and name why.
      setOn(!next)
      toast.error(
        result.error === "unavailable"
          ? t("unavailable")
          : result.error === "readOnly"
            ? t("readOnly")
            : result.error === "forbidden"
              ? t("forbidden")
              : t("failed")
      )
    })
  }

  return (
    <RecordCard as="section">
      <RecordCardHeader title={t("title")} />
      <ToggleField
        id="sale_enabled"
        label={t("label")}
        description={t("description")}
        checked={on}
        disabled={pending}
        onCheckedChange={onChange}
      />
    </RecordCard>
  )
}
