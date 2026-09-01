"use client"

import { useTranslations } from "next-intl"

import { CONTROL_SEGMENT_ITEM, CONTROL_SEGMENT_TRACK } from "@/components/ui/control"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"
import type { Locale } from "@/i18n/config"
import { cn } from "@/lib/utils"

/**
 * THE LANGUAGE ROW, once, for every surface that decides what language a
 * document will be READ in (the founder's standing requirement: "we need that
 * in each download option of pdf").
 *
 * It was born inside the PDF options popover and lived there alone, which was
 * fine while the only decision was "which language do I print this in". It is
 * not fine any more: a shared link is minted in a language too, and a language
 * row that looked or behaved even slightly differently on the share surfaces
 * would read as a second invention of the same idea. So the row is a component
 * now and the popover is one of its call sites, not its home.
 *
 * ── THE LABELS ARE ENDONYMS ─────────────────────────────────────────────────
 * `pdfOptions.english` / `pdfOptions.arabic` — the same two words in BOTH
 * message files on purpose, each language naming itself in its own script.
 * A language named only in the language you already read is no help to the
 * person this row exists for, and that person — the tenant holding the phone —
 * is the whole reason it exists. Each item carries its own `lang` (and `dir`
 * on the Arabic one) so the endonym is announced in its own language and
 * shapes right-to-left even inside an English panel.
 *
 * ── IT IS NEVER REMEMBERED ──────────────────────────────────────────────────
 * Orientation and paper are properties of the office's PRINTER and are
 * persisted; a language belongs to the person the paper is handed to and
 * changes from one document to the next. A remembered language is precisely
 * how an Arabic tenant receives English receipts for months because of one
 * English copy somebody made in March. So the value is always state owned by
 * the call site, seeded from that surface's honest default.
 */
export const LanguageChoice = ({
  value,
  onChange,
  label,
  disabled = false,
  className,
}: {
  value: Locale
  onChange: (next: Locale) => void
  /** Overrides the plain "Language" heading where a surface must say WHICH
   *  language it is setting — the share surfaces set the LINK's, standing a
   *  few pixels from a download button that sets its own. */
  label?: string
  disabled?: boolean
  className?: string
}) => {
  const t = useTranslations("pdfOptions")
  const heading = label ?? t("language")

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <span className="label-caps text-muted-foreground">{heading}</span>
      <Segmented aria-label={heading} className={cn("w-full", CONTROL_SEGMENT_TRACK)}>
        <SegmentedItem
          type="button"
          lang="en"
          disabled={disabled}
          aria-pressed={value === "en"}
          onClick={() => onChange("en")}
          className={CONTROL_SEGMENT_ITEM}
        >
          {t("english")}
        </SegmentedItem>
        <SegmentedItem
          type="button"
          lang="ar"
          dir="rtl"
          disabled={disabled}
          aria-pressed={value === "ar"}
          onClick={() => onChange("ar")}
          className={CONTROL_SEGMENT_ITEM}
        >
          {t("arabic")}
        </SegmentedItem>
      </Segmented>
    </div>
  )
}
