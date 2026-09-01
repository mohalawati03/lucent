import { getTranslations } from "next-intl/server"
import {
  BanIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  FilePlus2Icon,
  LandmarkIcon,
} from "lucide-react"

import type { Locale } from "@/i18n/config"
import { cn } from "@/lib/utils"
import { formatDate } from "@/lib/format"

type Step = {
  key: string
  label: string
  date: string | null
  Icon: typeof CircleCheckIcon
  /** done: it happened (has a date); active: the current terminal state; pending: not yet. */
  state: "done" | "active" | "pending"
  tone?: "bounced"
  note?: string | null
}

/**
 * The cheque's lifecycle as a timeline (§8.2): pending → deposited → cleared, or
 * → bounced. Each stage that has happened shows its timestamp; stages still
 * ahead read muted. The bounce agent extends this by writing the bounced_at and
 * reason it records here; this component only DISPLAYS whatever timestamps exist,
 * so it needs no change when that flow lands.
 */
export const ChequeStatusTimeline = async ({
  status,
  createdAt,
  depositedAt,
  clearedAt,
  bouncedAt,
  bounceReason,
  locale,
}: {
  status: string
  createdAt: string | null
  depositedAt: string | null
  clearedAt: string | null
  bouncedAt: string | null
  bounceReason: string | null
  locale: Locale
}) => {
  const t = await getTranslations("property.cheques")

  // A cheque that was replaced still bounced first: its bounce timestamp and
  // reason are the record that matters, so the bounce step shows whenever a
  // bounce happened, not only while the status is still literally "bounced".
  const bounced = status === "bounced" || Boolean(bouncedAt)
  const cleared = status === "cleared"

  const steps: Step[] = [
    {
      key: "created",
      label: t("detail.created"),
      date: createdAt,
      Icon: FilePlus2Icon,
      state: "done",
    },
    {
      key: "deposited",
      label: t("detail.deposited"),
      date: depositedAt,
      Icon: LandmarkIcon,
      state: depositedAt ? "done" : bounced || cleared ? "done" : "pending",
    },
  ]

  if (bounced) {
    steps.push({
      key: "bounced",
      label: t("detail.bounced"),
      date: bouncedAt,
      Icon: BanIcon,
      state: "active",
      tone: "bounced",
      note: bounceReason,
    })
  } else {
    steps.push({
      key: "cleared",
      label: t("detail.cleared"),
      date: clearedAt,
      Icon: CircleCheckIcon,
      state: cleared ? "done" : "pending",
    })
  }

  return (
    <ol className="flex flex-col gap-0">
      {steps.map((step, i) => {
        const last = i === steps.length - 1
        const muted = step.state === "pending"
        return (
          <li key={step.key} className="flex gap-3">
            <div className="flex flex-col items-center">
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full border",
                  step.tone === "bounced"
                    ? "border-transparent bg-bounced-surface text-bounced"
                    : muted
                      ? "border-border text-muted-foreground"
                      : "border-transparent bg-cleared-surface text-cleared"
                )}
              >
                {muted ? (
                  <CircleDashedIcon className="size-4" aria-hidden />
                ) : (
                  <step.Icon className="size-4" aria-hidden />
                )}
              </span>
              {!last && <span className="w-px flex-1 bg-border" aria-hidden />}
            </div>
            <div className={cn("pb-5", last && "pb-0")}>
              <p className={cn("text-sm font-medium", muted && "text-muted-foreground")}>
                {step.label}
              </p>
              <p className="numeric text-xs text-muted-foreground">
                {step.date ? formatDate(step.date, locale) : t("detail.stagePending")}
              </p>
              {step.note && (
                <p className="mt-1 max-w-prose text-sm text-bounced">{step.note}</p>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
