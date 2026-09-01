"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { CheckIcon, XIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { dismissChecklist } from "@/app/(onboarding)/actions"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { Checklist } from "@/lib/onboarding/checklist"
import { cn } from "@/lib/utils"

/**
 * The dashboard setup-checklist card (§8.14, "after the wizard"). The dashboard
 * decides where it sits; this owns what it says and how it clears. It shows the
 * steps he skipped as a short to-do with progress, and it disappears for good
 * once everything is done (the data source returns show:false) or he dismisses
 * it here. The state lives on onboarding_state, never in the browser, so a
 * dismissal follows him to another device.
 */
export const ChecklistCard = ({ data }: { data: Checklist }) => {
  const t = useTranslations("property.onboarding.checklist")
  const [gone, setGone] = useState(false)
  const [pending, startTransition] = useTransition()

  if (!data.show || gone) return null

  return (
    <Card>
      <CardHeader className="grid-cols-[1fr_auto]">
        <CardTitle>{t("title")}</CardTitle>
        <button
          type="button"
          aria-label={t("dismiss")}
          className="-me-1 -mt-1 inline-flex size-8 items-center justify-center self-start rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:size-11"
          onClick={() => {
            setGone(true)
            startTransition(async () => {
              await dismissChecklist()
            })
          }}
          disabled={pending}
        >
          <XIcon className="size-4" aria-hidden />
        </button>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <p className="numeric text-sm text-muted-foreground">
          {t("progress", { done: data.doneCount, total: data.total })}
        </p>
        <ul className="flex flex-col gap-1.5">
          {data.items.map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors pointer-coarse:min-h-11",
                  item.done ? "text-muted-foreground" : "hover:bg-accent"
                )}
              >
                <span
                  className={cn(
                    "flex size-5 items-center justify-center rounded-full border",
                    item.done ? "border-cleared bg-cleared-surface text-cleared" : "border-border"
                  )}
                >
                  {item.done && <CheckIcon className="size-3" aria-hidden />}
                </span>
                <span className={cn(item.done && "line-through")}>{t(`item.${item.key}`)}</span>
              </Link>
            </li>
          ))}
        </ul>
        {data.doneCount < data.total && (
          <Button asChild variant="ghost" size="sm" className="self-start">
            <Link href="/onboarding">{t("resume")}</Link>
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
