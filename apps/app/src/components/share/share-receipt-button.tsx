"use client"

import { useState, useTransition } from "react"
import { useLocale, useTranslations } from "next-intl"
import { Share2Icon } from "lucide-react"
import { toast } from "sonner"

import { LanguageChoice } from "@/components/shared/language-choice"
import { Button } from "@/components/ui/button"
import type { Locale } from "@/i18n/config"
import { revokeReceiptShare, shareReceipt, type ShareState } from "@/lib/share/actions"

import { ShareResult } from "./share-result"

/**
 * The Share control on a payment receipt (§8.15). Office staff+ (the receipt
 * surface): pressing it mints a link through shareReceipt and reveals it once.
 * The mint is re-authorised inside create_share_link, so this button is a
 * convenience over a guarantee that lives in the database.
 *
 * ── THE LANGUAGE ROW (the founder's standing requirement, one hop out) ───────
 * Every download button in the app offers a language. This one did not, and it
 * is the only path in the whole product that reaches the TENANT: the office
 * mints a link, sends it on WhatsApp, and the tenant opens a page and takes a
 * PDF off it. The language on that PDF was the STAFF member's own — so an
 * English-reading office handed every Arabic-reading tenant an English
 * receipt, with no control on either end. The founder's exact complaint,
 * arriving through the one door nobody had put the control on.
 *
 * The choice is made HERE, before the link exists, because this is the moment
 * a person who knows the tenant is looking at the screen. It seeds from the
 * staff member's own locale — exactly what the action stamped on the token
 * before this row existed — so a sharer who ignores it mints precisely what
 * they minted yesterday. It is the same LanguageChoice the PDF options popover
 * uses, endonyms and all, so it is recognisably the same decision.
 *
 * The label says LINK language rather than plain "Language": a few pixels up
 * this page there is a Download button with a language row of its own, and two
 * unqualified "Language" headings on one screen would be a puzzle. The note
 * underneath is the honest half — this is a default, not a lock, because the
 * page at the other end lets the tenant switch.
 */
export const ShareReceiptButton = ({ paymentId }: { paymentId: string }) => {
  const t = useTranslations("share")
  const viewerLocale = useLocale() as Locale
  const [lang, setLang] = useState<Locale>(viewerLocale)
  const [busy, start] = useTransition()
  const [result, setResult] = useState<Extract<ShareState, { ok: true }> | null>(null)

  const mint = () =>
    start(async () => {
      const state = await shareReceipt(paymentId, lang)
      if (!state.ok) {
        toast.error(t(`errors.${state.error}`))
        return
      }
      setResult(state)
    })

  return (
    <div className="flex flex-col gap-3">
      {!result && (
        <>
          <div className="flex flex-col gap-2">
            <LanguageChoice
              value={lang}
              onChange={setLang}
              label={t("language")}
              disabled={busy}
            />
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t("languageNote")}
            </p>
          </div>
          <Button type="button" variant="outline" onClick={mint} disabled={busy}>
            <Share2Icon aria-hidden />
            {busy ? t("minting") : t("button")}
          </Button>
        </>
      )}
      {result && (
        <ShareResult
          url={result.url}
          expiresAt={result.expiresAt}
          onRevoke={() => revokeReceiptShare(result.shareId)}
        />
      )}
    </div>
  )
}
