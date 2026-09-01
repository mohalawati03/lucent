"use client"

import { useActionState, useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { saveNumbering } from "@/app/(workspace)/(staff)/settings/actions"
import { useUnsavedChanges } from "@/components/property/use-unsaved-changes"
import {
  type NumberingFieldErrors,
  type NumberingState,
} from "@/components/settings/schema"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export type NumberingData = {
  receipt_prefix: string
  receipt_next_number: number
  contract_prefix: string
  contract_next_number: number
}

const initial: NumberingState = { ok: false }

/**
 * Receipt and contract numbering (§8.12), owner only. The next-number counters
 * are read-only — they are on no client grant and only move forward — so only
 * the prefixes are editable. A prefix that would re-issue a number already
 * printed is refused by guard_org_numbering, surfaced here as a plain message.
 */
export const NumberingForm = ({ data }: { data: NumberingData }) => {
  const t = useTranslations("property.settings.numbering")
  const router = useRouter()
  const [state, action, pending] = useActionState(saveNumbering, initial)
  const seen = useRef(0)
  const guard = useUnsavedChanges()

  useEffect(() => {
    if (state.ok) {
      seen.current += 1
      guard.release()
      toast.success(t("saved"))
      router.refresh()
    }
  }, [state, router, t, guard])

  const errors: NumberingFieldErrors = state.ok ? {} : (state.fieldErrors ?? {})
  const formError = !state.ok ? state.formError : undefined

  return (
    // gap-8 between the two sections and p-6 inside each (note 29): two small
    // cards jammed together read as one dense block, and these are decisions
    // an owner makes once and carefully.
    <form action={action} className="flex flex-col gap-8" {...guard.formProps}>
      {/* FLAT (founder note 40): a settings card is a borderless plane on the canvas — the shadow the ui Card ships is silenced in both palettes, nothing else about the dress changes. */}
      <Card className="[--card-spacing:--spacing(6)] shadow-none">
        <CardHeader>
          <CardTitle className="text-sm">{t("receiptTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="receipt_prefix">{t("prefix")}</Label>
            <Input
              id="receipt_prefix"
              name="receipt_prefix"
              defaultValue={data.receipt_prefix}
              dir="ltr"
              maxLength={16}
              aria-invalid={errors.receipt_prefix ? true : undefined}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="receipt_next">{t("nextNumber")}</Label>
            <Input
              id="receipt_next"
              value={data.receipt_next_number}
              readOnly
              disabled
              dir="ltr"
              className="numeric"
            />
            <p className="text-xs text-muted-foreground">{t("nextNumberHint")}</p>
          </div>
        </CardContent>
      </Card>

      <Card className="[--card-spacing:--spacing(6)] shadow-none">
        <CardHeader>
          <CardTitle className="text-sm">{t("contractTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="contract_prefix">{t("prefix")}</Label>
            <Input
              id="contract_prefix"
              name="contract_prefix"
              defaultValue={data.contract_prefix}
              dir="ltr"
              maxLength={16}
              aria-invalid={errors.contract_prefix ? true : undefined}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="contract_next">{t("nextNumber")}</Label>
            <Input
              id="contract_next"
              value={data.contract_next_number}
              readOnly
              disabled
              dir="ltr"
              className="numeric"
            />
            <p className="text-xs text-muted-foreground">{t("nextNumberHint")}</p>
          </div>
        </CardContent>
      </Card>

      {formError && (
        <p role="alert" className="text-sm text-destructive-ink">
          {t(`errors.${formError}`)}
        </p>
      )}

      {guard.dialog}

      <div className="flex items-center gap-2">
        {/* loading, not disabled: the Button keeps its label, adds a spinner,
            marks itself aria-busy and refuses a second click, so the round trip
            cannot be posted twice. */}
        <Button type="submit" loading={pending}>
          {pending ? t("saving") : t("save")}
        </Button>
      </div>
    </form>
  )
}
