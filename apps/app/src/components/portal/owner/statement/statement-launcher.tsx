"use client"

import { useMemo, useState, useTransition } from "react"
import { useLocale, useTranslations } from "next-intl"
import { Share2Icon } from "lucide-react"
import { toast } from "sonner"

import type { Locale } from "@/i18n/config"
import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { Button } from "@/components/ui/button"
import { CONTROL_TRIGGER } from "@/components/ui/control"
import { Input } from "@/components/ui/input"
import { LanguageChoice } from "@/components/shared/language-choice"
import { PdfOptionsButton } from "@/components/shared/pdf-options-button"
import { ShareResult } from "@/components/share/share-result"
import { revokeStatementShare, shareStatement, type ShareState } from "@/lib/share/actions"
import { cn } from "@/lib/utils"

/**
 * The period picker for the owner statement (§9, §8.15). The owner chooses a
 * month or a custom range and the statement recomputes from the period-correct
 * views — the picker only ever hands the route a `from`/`to` pair and, for a
 * single-building statement, the building id; the share and period-share
 * arithmetic is the view's, never the client's (§9). The generate control is a
 * real link to the PDF route, so the resulting statement is itself a shareable
 * URL (§8.15 point 3) and opens in the browser's PDF viewer.
 *
 * `buildingId` present ⇒ a statement for that one building; absent ⇒ combined
 * across the whole portfolio. Read-only, like the rest of the portal.
 *
 * The dress is the WORKSPACE's: the porcelain plane every card on the office's
 * record pages is drawn on (shared/record-card), headed by its own 20px title
 * over the quiet context line — no ledger rule, because the founder's design
 * parts its bands with the canvas and nothing else. The presets stay control
 * pills out of ui/control — silent white inside the white card, exactly as the
 * dashboard's own controls sit, with the brand wash saying "pressable" under
 * the finger — and the dates stay on the workspace field.
 */

const iso = (d: Date): string => d.toISOString().slice(0, 10)

const startOfMonth = (offset = 0): string => {
  const n = new Date()
  return iso(new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + offset, 1)))
}
const endOfMonth = (offset = 0): string => {
  const n = new Date()
  return iso(new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + offset + 1, 0)))
}
const startOfYear = (): string => iso(new Date(Date.UTC(new Date().getUTCFullYear(), 0, 1)))
const today = (): string => iso(new Date())

type Preset = "thisMonth" | "lastMonth" | "yearToDate"

export const StatementLauncher = ({ buildingId }: { buildingId?: string }) => {
  const t = useTranslations("portal.owner.statement.launcher")
  const locale = useLocale() as Locale

  const tShare = useTranslations("share")
  const [from, setFrom] = useState(startOfMonth())
  const [to, setTo] = useState(endOfMonth())
  const [busy, startShare] = useTransition()
  const [shareState, setShareState] = useState<Extract<ShareState, { ok: true }> | null>(null)
  /* THE SHARED LINK GETS ITS OWN LANGUAGE, and it is not the same decision as
     the download beside it. The owner downloads for THEMSELVES and reads the
     portal in their own language; they SHARE with an accountant, a co-owner,
     a bank — someone whose language the portal has never been told. Before
     this row the token simply inherited the sharer's locale, which is right
     often enough to be invisible when it is wrong. So it seeds from exactly
     that inherited locale (nothing regresses for an owner who just presses
     Share) and is then theirs to change. Not persisted: a language belongs to
     the person the paper is handed to, and the next link may go elsewhere. */
  const [shareLang, setShareLang] = useState<Locale>(locale)

  /* A link is stamped with its language at the moment it is minted, so a link
     already on screen cannot follow the row afterwards. Left alone, an owner
     who minted in English and then pressed العربية would be looking at a
     control and a link that disagree, with nothing saying which one the
     recipient will get. The dates clear the result for exactly this reason;
     the language is the same kind of change, so it clears it the same way. */
  const chooseShareLang = (next: Locale) => {
    setShareLang(next)
    setShareState(null)
  }

  const mintShare = () =>
    startShare(async () => {
      const state = await shareStatement({ buildingId, from, to, locale: shareLang })
      if (!state.ok) {
        toast.error(tShare(`errors.${state.error}`))
        return
      }
      setShareState(state)
    })

  const applyPreset = (preset: Preset) => {
    setShareState(null)
    if (preset === "thisMonth") {
      setFrom(startOfMonth())
      setTo(endOfMonth())
    } else if (preset === "lastMonth") {
      setFrom(startOfMonth(-1))
      setTo(endOfMonth(-1))
    } else {
      setFrom(startOfYear())
      setTo(today())
    }
  }

  const href = useMemo(() => {
    const params = new URLSearchParams({ from, to, lang: locale })
    if (buildingId) params.set("building", buildingId)
    return `/owner/statement?${params.toString()}`
  }, [from, to, locale, buildingId])

  const valid = from !== "" && to !== ""
  const presets: Preset[] = ["thisMonth", "lastMonth", "yearToDate"]

  // A combined statement (no buildingId) covers the whole portfolio; say so, so
  // the owner is not left guessing which buildings the paper will name.
  const title = buildingId ? t("title") : t("combinedTitle")
  const subtitle = buildingId ? t("subtitle") : t("combinedSubtitle")

  return (
    <RecordCard as="section">
      <RecordCardHeader title={title} description={subtitle} />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => applyPreset(preset)}
              className={cn(
                CONTROL_TRIGGER,
                "inline-flex items-center font-medium text-muted-foreground transition-colors hover:bg-brand-wash hover:text-brand-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              )}
            >
              {t(`presets.${preset}`)}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs text-muted-foreground">{t("from")}</span>
            <Input
              type="date"
              inputSize="md"
              className="numeric"
              value={from}
              max={to || undefined}
              onChange={(e) => {
                setFrom(e.target.value)
                setShareState(null)
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs text-muted-foreground">{t("to")}</span>
            <Input
              type="date"
              inputSize="md"
              className="numeric"
              value={to}
              min={from || undefined}
              onChange={(e) => {
                setTo(e.target.value)
                setShareState(null)
              }}
            />
          </label>
        </div>

        {/* The LINK's language, said before the link exists. The heading is
            qualified ("link language") on purpose: the Download button a few
            pixels away carries a language row of its own, and two bare
            "Language" headings on one card would be a puzzle rather than a
            choice. Same component, same endonyms, same dress as that row —
            one system, asked twice because there are genuinely two answers. */}
        <div className="flex flex-col gap-2 sm:max-w-xs">
          <LanguageChoice
            value={shareLang}
            onChange={chooseShareLang}
            label={tShare("language")}
            disabled={busy}
          />
          <p className="text-xs leading-relaxed text-muted-foreground">
            {tShare("languageNote")}
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          {/* The download opens the shared PDF options popover (phase 5, B):
              language, orientation and paper size ride the statement route as
              query params; copies/colour stay in the browser's print dialog.
              The owner is reading their own statement, so the language row
              opens on the language they are reading the portal in — the same
              locale the href already carries, and the same one the route
              would fall back to on its own. */}
          <PdfOptionsButton
            kind="statement"
            variant="default"
            defaultLang={locale}
            disabled={!valid}
            className="w-full sm:flex-1"
            primary={{ href, label: t("download") }}
          />
          {/* Share by WhatsApp, not an email attachment (§8.15 point 3): a short,
              expiring, unguessable link to a mobile view of this exact statement. */}
          <Button
            type="button"
            variant="outline"
            onClick={mintShare}
            disabled={!valid || busy}
            className="w-full sm:w-auto"
          >
            <Share2Icon aria-hidden />
            {busy ? tShare("minting") : tShare("button")}
          </Button>
        </div>

        {shareState && (
          <ShareResult
            url={shareState.url}
            expiresAt={shareState.expiresAt}
            onRevoke={() => revokeStatementShare(shareState.shareId)}
          />
        )}
      </div>
    </RecordCard>
  )
}
