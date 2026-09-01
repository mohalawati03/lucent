import * as React from "react"
import { useLocale, useTranslations } from "next-intl"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"

import type { Locale } from "@/i18n/config"
import { CONTROL_TRIGGER_ON_CANVAS } from "@/components/ui/control"
import { cn } from "@/lib/utils"

/**
 * The bar under a list: how much of it you are looking at, how to get more of
 * it, and how much to show at a time.
 *
 * ── it is made of LINKS, not state ───────────────────────────────────────────
 * Every control in this app's lists rewrites the query string and lets the
 * server re-fetch (§13). So does this: prev, next, every page number and every
 * page size is an <a href>. That keeps the whole component renderable from a
 * server page with no island and no JavaScript, makes every control
 * middle-clickable and bookmarkable, and means the browser's own back button
 * does the right thing. A "disabled" direction is a real disabled <button>
 * rather than a dead link, so a keyboard hears that it is unavailable instead
 * of finding nothing there.
 *
 * ── two shapes of pagination, because the data has two ───────────────────────
 * The lists in this app are KEYSET paginated: they fetch one row more than they
 * show to learn whether a next page exists, which is fast and stable while rows
 * are being added, and which cannot know a total. So `total` is optional, and
 * without it the count line says "Showing 50 so far" rather than inventing a
 * denominator. A page that genuinely counts its rows passes `total`, and may
 * pass `page`/`pageCount`/`hrefForPage` to get numbered pages as well.
 *
 * ── the arrows mirror ────────────────────────────────────────────────────────
 * "Next" points at the inline end, which is the right edge in English and the
 * LEFT edge in Arabic, so the chevrons are flipped under rtl. They also carry
 * their word: a bare arrow is exactly the kind of control this reader hesitates
 * over, and the words are two syllables long.
 *
 * Figures are formatted with the numbering system pinned to `latn`, like every
 * other number in the product (§5): an Arabic office reads Western digits, and
 * a bare ICU `{n}` argument would hand them Arabic-Indic ones.
 *
 * ── the dress is the control skin's, imported not restated ───────────────────
 * The founder's note 33 names this bar directly: the next and previous buttons
 * and the 25/50 choice must wear what the overview's "Last 12 months" pill
 * wears. The bar stands under the table on the page ground, so every enabled
 * control takes CONTROL_TRIGGER_ON_CANVAS wholesale — h-11 card-fill pill, no
 * border and, since founder note 16b, NO LIFT: the pager sits under a flat
 * table plane and had been the one row of shadowed objects on the page. States
 * are cn() overrides ON that string rather than a second copy of it, so the
 * `shadow-none` a couple of them still carry is now a harmless restatement
 * rather than a correction.
 *
 * THE CURRENT PAGE AND THE CHOSEN PAGE SIZE ARE THE ORG PRIMARY (the standing
 * brand-colour law). They were `bg-ink` — the fixed near-black chip, which is
 * explicitly NOT client-themed — so the one mark that says "you are here" in
 * every list in the product was the one mark that ignored the office's
 * Branding. It rides --primary / --primary-foreground now, the same pair the
 * rail's active circle, the primary button, the segmented choice and the view
 * switcher paint, so all five retheme together the moment Primary Colour
 * saves. Both halves arrive measured from contrast.ts (fill ≥3:1 on the page,
 * label ≥4.5:1 on the fill), which is what the fixed ink used to buy by
 * refusing to move.
 */

const pagerBase =
  "inline-flex items-center justify-center gap-1.5 font-medium whitespace-nowrap outline-none transition-colors [&_svg]:size-4 [&_svg]:shrink-0"

const pagerEnabled = cn(
  CONTROL_TRIGGER_ON_CANVAS,
  "text-foreground hover:bg-brand-wash hover:text-brand-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background"
)

/* A page that does not exist is not a colour problem and not a warning — it is
   simply not there, so it keeps the pill's box and loses its surface: no fill,
   no lift, quiet text (§6). */
const pagerDisabled = cn(
  CONTROL_TRIGGER_ON_CANVAS,
  "cursor-not-allowed bg-transparent shadow-none text-muted-foreground/60"
)

/* The BRAND pill: aria-current made visible, in the office's own colour
   (brand-colour law — never bg-ink, never a hex). Sits on the ON_CANVAS dress
   so its box can never drift from its neighbours'; only the surface flips. */
const pagerCurrent = cn(
  CONTROL_TRIGGER_ON_CANVAS,
  "bg-primary text-primary-foreground shadow-none"
)

const numberFor = (locale: string) =>
  new Intl.NumberFormat(locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM")

const PagerControl = ({
  href,
  direction,
  label,
}: {
  href?: string | null
  direction: "prev" | "next"
  label: string
}) => {
  /* rtl:rotate-180, not a swapped glyph: one chevron that always points at the
     inline end (or start) in whichever direction the page runs. */
  const Icon = direction === "prev" ? ChevronLeftIcon : ChevronRightIcon
  const icon = <Icon aria-hidden className="rtl:rotate-180" />

  if (!href) {
    return (
      <button
        type="button"
        disabled
        className={cn(pagerBase, pagerDisabled)}
      >
        {direction === "prev" && icon}
        {label}
        {direction === "next" && icon}
      </button>
    )
  }

  return (
    <a href={href} className={cn(pagerBase, pagerEnabled)} rel={direction}>
      {direction === "prev" && icon}
      {label}
      {direction === "next" && icon}
    </a>
  )
}

/**
 * The window of page numbers: first, last, the current one and its neighbours,
 * with a gap where pages were left out. Never more than seven controls, because
 * a row of forty page numbers is not navigation.
 */
const pageWindow = (page: number, pageCount: number): (number | "gap")[] => {
  if (pageCount <= 7) {
    return Array.from({ length: pageCount }, (_, index) => index + 1)
  }

  const pages = new Set([1, pageCount, page, page - 1, page + 1])
  const sorted = [...pages]
    .filter((value) => value >= 1 && value <= pageCount)
    .sort((a, b) => a - b)

  const out: (number | "gap")[] = []
  sorted.forEach((value, index) => {
    if (index > 0 && value - (sorted[index - 1] as number) > 1) out.push("gap")
    out.push(value)
  })
  return out
}

export const Pagination = ({
  shown,
  total,
  prevHref,
  nextHref,
  page,
  pageCount,
  hrefForPage,
  pageSize,
  className,
}: {
  /** Rows the reader can see right now. */
  shown: number
  /** Rows matching the query in total. Omit for a keyset list, which cannot know. */
  total?: number
  prevHref?: string | null
  nextHref?: string | null
  /** 1-based. Only for a list that genuinely counts pages. */
  page?: number
  pageCount?: number
  hrefForPage?: (page: number) => string
  /** The page-size choice, as a link per size. */
  pageSize?: {
    value: number
    options: number[]
    href: (size: number) => string
  }
  className?: string
}) => {
  const t = useTranslations("ui.table")
  const locale = useLocale() as Locale
  const nf = numberFor(locale)

  const numbered =
    page !== undefined && pageCount !== undefined && hrefForPage && pageCount > 1

  return (
    <nav
      aria-label={t("pagination")}
      data-slot="pagination"
      /* A screen control: on paper the list itself is the document (§8.16). */
      className={cn(
        "no-print flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-3",
        className
      )}
    >
      {/* The count first, because the question is "how much of this am I
          looking at" before it is "show me more". */}
      <p className="numeric text-sm text-muted-foreground">
        {total === undefined
          ? t("showingSoFar", { shown: nf.format(shown) })
          : t("showing", { shown: nf.format(shown), total: nf.format(total) })}
      </p>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        {pageSize && (
          <div
            role="group"
            aria-label={t("rowsPerPage")}
            className="flex items-center gap-2"
          >
            <span className="text-sm text-muted-foreground">
              {t("rowsPerPage")}
            </span>
            {/* The choices live INSIDE one white pill — the greeting band's
                grammar: a card pill carrying an ink mark. The track takes the
                ON_CANVAS dress and swaps the trigger's own padding for p-1, so
                the h-9 choices inside land the track back on the family's 44px;
                h-auto + min-h lets the coarse-pointer bump below grow the pill
                instead of clipping its children. */}
            <div
              className={cn(
                CONTROL_TRIGGER_ON_CANVAS,
                "inline-flex h-auto min-h-11 items-center gap-1 p-1"
              )}
            >
              {pageSize.options.map((size) => {
                const current = size === pageSize.value
                return (
                  <a
                    key={size}
                    href={pageSize.href(size)}
                    aria-current={current ? "true" : undefined}
                    className={cn(
                      "numeric inline-flex h-9 min-w-9 items-center justify-center rounded-pill px-2.5 text-2xs outline-none transition-colors pointer-coarse:h-11 pointer-coarse:min-w-11",
                      "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card",
                      current
                        ? /* the chosen size wears the office's Primary, the
                             same fill the current page above it wears */
                          "bg-primary font-medium text-primary-foreground"
                        : "text-muted-foreground hover:bg-brand-wash hover:text-brand-ink"
                    )}
                  >
                    {nf.format(size)}
                  </a>
                )
              })}
            </div>
          </div>
        )}

        {/* gap-2, not gap-1: round pills packed edge to edge read as one long
            caterpillar; the canvas between them is what keeps them buttons. */}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <PagerControl
            href={prevHref}
            direction="prev"
            label={t("previous")}
          />

          {/* The numbers are a DESKTOP affordance. Nine unbreakable controls do
              not fit a phone, and wrapping them onto three lines turns the
              bottom of a list into a keypad; below sm the reader keeps the
              count and the two directions, which is what a phone is for. */}
          {numbered && (
            <span className="hidden items-center gap-2 sm:flex">
              {pageWindow(page, pageCount).map((entry, index) =>
                entry === "gap" ? (
                  <span
                    // A gap has no identity beyond where it falls.
                    key={`gap-${index}`}
                    aria-hidden
                    className="px-1 text-sm text-muted-foreground"
                  >
                    ...
                  </span>
                ) : entry === page ? (
                  <span
                    key={entry}
                    aria-current="page"
                    aria-label={t("pageOf", {
                      page: nf.format(entry),
                      total: nf.format(pageCount),
                    })}
                    /* min-w-11 with the tighter px: a one-digit page is a 44px
                       round mark, a three-digit one stretches the same pill. */
                    className={cn(pagerBase, pagerCurrent, "numeric min-w-11 px-3")}
                  >
                    {nf.format(entry)}
                  </span>
                ) : (
                  <a
                    key={entry}
                    href={hrefForPage(entry)}
                    aria-label={t("page", { page: nf.format(entry) })}
                    className={cn(pagerBase, pagerEnabled, "numeric min-w-11 px-3")}
                  >
                    {nf.format(entry)}
                  </a>
                )
              )}
            </span>
          )}

          <PagerControl href={nextHref} direction="next" label={t("next")} />
        </div>
      </div>
    </nav>
  )
}
