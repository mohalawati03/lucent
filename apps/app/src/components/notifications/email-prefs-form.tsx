"use client"

import * as React from "react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { updateEmailPrefs } from "@/lib/notifications/actions"
import { NOTIFICATION_TYPES, emailEnabled, type EmailPrefs } from "@/lib/notifications/types"

/**
 * Per-user email preferences (§8.13): which trigger types are emailed in the
 * daily digest. Every type defaults ON (opt-out), so a fresh account is emailed
 * everything until it turns something off. The in-app centre is unaffected —
 * these switches govern email only.
 */
export const EmailPrefsForm = ({ initial }: { initial: EmailPrefs }) => {
  const t = useTranslations("notifications")
  const [prefs, setPrefs] = React.useState<EmailPrefs>(() => {
    const seed: EmailPrefs = {}
    for (const type of NOTIFICATION_TYPES) seed[type] = emailEnabled(initial, type)
    return seed
  })
  const [pending, startTransition] = React.useTransition()

  const toggle = (type: (typeof NOTIFICATION_TYPES)[number]) =>
    setPrefs((prev) => ({ ...prev, [type]: !prev[type] }))

  const onSave = () =>
    startTransition(async () => {
      const res = await updateEmailPrefs(prefs)
      if (res.ok) toast.success(t("prefs.saved"))
      else toast.error(t("prefs.error"))
    })

  return (
    // The settings surface's grammar (note 73a): every other tab stands its
    // content on a card, and this list sat naked on the canvas — beige behind
    // white switches, unreadable. The Card brings the paper, the radius and
    // the p-6 the neighbouring tabs use; the list keeps its row dividers and
    // drops its own border, because workspace cards are borderless planes.
    <div className="flex flex-col gap-8">
      {/* FLAT (founder note 40): a settings card is a borderless plane on the canvas — the ui Card shadow is silenced on every settings tab. */}
      <Card className="[--card-spacing:--spacing(6)] shadow-none">
        <CardHeader>
          <CardTitle className="text-sm">{t("prefs.title")}</CardTitle>
          <p className="text-xs text-muted-foreground">{t("prefs.description")}</p>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-border">
            {NOTIFICATION_TYPES.map((type) => {
              const on = prefs[type] === true
              return (
                // No horizontal padding of its own: the card's p-6 is the
                // inset, so the dividers run the full content width like a
                // table's.
                <li key={type} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">{t(`types.${type}.label`)}</p>
                    <p className="text-xs text-muted-foreground">{t(`types.${type}.hint`)}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label={t(`types.${type}.label`)}
                    onClick={() => toggle(type)}
                    className={[
                      "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background outline-none before:absolute before:inset-x-0 before:-inset-y-2.5 before:hidden before:content-[''] pointer-coarse:before:block",
                      on ? "bg-primary" : "bg-muted",
                    ].join(" ")}
                  >
                    <span
                      className={[
                        "inline-block size-5 rounded-full bg-card shadow transition-transform motion-reduce:transition-none",
                        on ? "translate-x-5.5 rtl:-translate-x-5.5" : "translate-x-0.5 rtl:-translate-x-0.5",
                      ].join(" ")}
                    />
                  </button>
                </li>
              )
            })}
          </ul>
        </CardContent>
      </Card>

      <div>
        <Button type="button" onClick={onSave} disabled={pending}>
          {pending ? t("prefs.saving") : t("prefs.save")}
        </Button>
      </div>
    </div>
  )
}
