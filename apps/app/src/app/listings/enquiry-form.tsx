"use client"

import { useActionState } from "react"
import { useTranslations } from "next-intl"

import { submitEnquiry, type EnquiryResult } from "./actions"

/**
 * Ask about a property. The answer goes to the agent handling it, inside the
 * office — never to the owner, whose details this site never shows. A hidden
 * field catches bots; a person only ever sees name, phone and a question.
 */
export const EnquiryForm = ({ listingId }: { listingId: string }) => {
  const t = useTranslations("publicSite.enquiry")
  const action = submitEnquiry.bind(null, listingId)
  const [state, formAction, pending] = useActionState<EnquiryResult | null, FormData>(action, null)

  if (state?.ok) {
    return (
      <p role="status" className="rounded-xl bg-brand-wash/70 p-4 text-sm">
        {t("thanks")}
      </p>
    )
  }

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <div className="hidden" aria-hidden>
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">{t("name")}</span>
        <input name="name" required maxLength={200} autoComplete="name" className="h-11 rounded-lg border border-input bg-background px-3" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">{t("phone")}</span>
        <input
          name="phone"
          required
          maxLength={40}
          inputMode="tel"
          autoComplete="tel"
          dir="ltr"
          className="numeric h-11 rounded-lg border border-input bg-background px-3"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">{t("message")}</span>
        <textarea name="message" rows={3} maxLength={2000} placeholder={t("messagePlaceholder")} className="rounded-lg border border-input bg-background px-3 py-2" />
      </label>
      {state && !state.ok && (
        <p role="alert" className="text-sm text-destructive-ink">
          {t(`errors.${state.error}`)}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="h-11 rounded-lg bg-primary text-sm font-medium text-primary-foreground disabled:opacity-60"
      >
        {pending ? t("sending") : t("send")}
      </button>
    </form>
  )
}
