"use client"

import { useLocale, useTranslations } from "next-intl"
import { RefreshCwIcon, Trash2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { Locale } from "@/i18n/config"

import { MapSheet } from "./map-sheet"
import { discard, retryAll, type OutboxState } from "./outbox"

const time = (ms: number, locale: Locale) =>
  new Intl.DateTimeFormat(locale === "ar" ? "ar-OM-u-nu-latn" : "en-GB", { hour: "2-digit", minute: "2-digit" }).format(ms)

/** What is still on the phone, waiting for a signal — and anything the server refused. */
export function OutboxPanel({ state, onClose }: { state: OutboxState; onClose: () => void }) {
  const t = useTranslations("admin.map.outbox")
  const locale = useLocale() as Locale
  const failed = state.entries.filter((e) => e.failed)

  return (
    <MapSheet
      open
      onClose={onClose}
      title={t("title")}
      footer={
        <Button type="button" className="w-full" onClick={() => void retryAll()} disabled={state.entries.length === 0}>
          <RefreshCwIcon aria-hidden />
          {t("retry")}
        </Button>
      }
    >
      <div className="flex flex-col gap-3 pt-1">
        <p className="text-sm text-muted-foreground">
          {state.blocked === "auth" ? t("blocked") : !state.online ? t("offline") : state.entries.length === 0 ? t("empty") : t("waiting")}
        </p>
        {state.blocked === "auth" && (
          <Button type="button" variant="secondary" asChild>
            <a href="/login">{t("signIn")}</a>
          </Button>
        )}
        <ul className="flex flex-col gap-1.5">
          {state.entries.map((e) => (
            <li key={e.key} className="flex items-center gap-3 rounded-xl border border-border px-3 py-2.5 text-sm">
              <span className="w-12 shrink-0 tabular-nums text-muted-foreground">{time(e.createdAt, locale)}</span>
              <span className="min-w-0 flex-1">
                <span className="font-medium">
                  {t(`op.${e.op === "media" ? (e.body.kind === "voice" ? "voice" : "photo") : e.op}`)}
                </span>
                {e.failed ? (
                  <span className="block text-destructive-ink">{t("refused", { reason: e.error ?? "" })}</span>
                ) : e.attempts > 0 ? (
                  <span className="block text-muted-foreground">{t("attempts", { n: e.attempts })}</span>
                ) : null}
              </span>
              {e.failed && (
                <button
                  type="button"
                  onClick={() => void discard(e.key)}
                  className="inline-flex size-10 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
                  aria-label={t("discard")}
                >
                  <Trash2Icon className="size-4" aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
        {failed.length > 0 && <p className="text-xs text-muted-foreground">{t("refusedNote")}</p>}
      </div>
    </MapSheet>
  )
}
