import * as React from "react"
import Link from "next/link"
import { ArrowLeftIcon } from "lucide-react"

import { RecordActions } from "@/components/shared/record-actions"
import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { pageWidthClass, type PageWidth } from "@/components/shared/collection-page"
import { STATUS_TONE_ICONS, type StatusTone } from "@/components/ui/status-chip"
import { cn } from "@/lib/utils"

/* The card and its title row live in their own module so that client callers
   (the documents card, the unit sections) can take the plane without pulling
   this wrapper into the browser bundle. Re-exported so a page importing the
   record page keeps one import. */
export { RecordCard, RecordCardHeader }

/**
 * THE RECORD PAGE (§6.2) — the shape every "one of something" takes: a
 * building, a unit, a tenant, an owner, a contract.
 *
 *   back link                                  ← `back`
 *   the cover, when the record has one         ← `cover`
 *   ┌ IDENTITY CARD ─────────────────────────────────────────────┐
 *   │ record name + status + actions menu      ← title/status/…   │
 *   │ key facts, inline                        ← `facts`          │
 *   └─────────────────────────────────────────────────────────────┘
 *   tabs                                       ← `tabs`
 *   summary strip of 3-4 key numbers           ← `stats`
 *   content cards                              ← children
 *
 * ── it is drawn in the FOUNDER'S language, which is the dashboard's ─────────
 * Porcelain planes floating on the warm canvas at the design's 12px gutter,
 * 27px radius, no borders and no shadows — the canvas between two cards is what
 * separates them. THE PAGE TAKES NO MEASURE OF ITS OWN: the canvas already sets
 * the content column, and a `max-w-6xl` centred inside it is what left every
 * record page inset from the header printed above it (about 110px a side at
 * 1440). `width` survives for a page that genuinely wants a narrower measure;
 * the default is the column the chrome hands it.
 *
 * The retired ledger rule leaves with the old skin: the bands are parted by
 * canvas, and the one hairline left on the page is the tab strip's own bottom
 * edge, which is the line the active tab's bar sits on.
 *
 * ── the API, which matters more than the looks ───────────────────────────────
 * `facts` and `stats` are DATA, not markup, because they are the two bands whose
 * typography must not drift: a fact is a short attribute (an area, a year, a
 * plot number) set at the body size, a stat is a FIGURE, set large and tabular
 * and aligned in a strip. A page that hands its own markup to either would be
 * free to set a 13px label, and eventually one would.
 *
 * Everything else is a slot, so the page keeps whatever it already builds — its
 * own status chip, its own edit button, its own tab strip — and the wrapper
 * stays a server component with no JavaScript of its own except the actions
 * menu's trigger.
 *
 * ── only problems get colour (§6 of the brief's aesthetic rules) ─────────────
 * A stat's `tone` is optional and its default is nothing at all: a record with
 * nothing wrong is a page of black figures on Porcelain. When a tone IS set it
 * is one of the app's five FIXED semantic tones, never the client's brand, and
 * it arrives with the tone's glyph — a red number with no icon and no word is
 * colour carrying meaning alone, which §3 forbids outright.
 */

export type RecordFact = {
  label: string
  /** Short. A phone number, a governorate, a percentage — not a paragraph. */
  value: React.ReactNode
}

export type RecordStat = {
  label: string
  /** The figure itself, already formatted and localised by the page. */
  value: React.ReactNode
  /** The quiet line under it: "6 items", "since March". */
  hint?: string
  /** Set ONLY when this number is a problem. Default is no colour at all. */
  tone?: StatusTone
}

const STAT_TONE_CLASS: Record<StatusTone, string> = {
  cleared: "text-cleared",
  pending: "text-pending",
  overdue: "text-overdue",
  bounced: "text-bounced",
  neutral: "text-foreground",
}

export type RecordTab = {
  /** Stable key — also the `?tab=` value the page reads. */
  key: string
  label: string
  href: string
  current: boolean
  /**
   * A quiet count beside the label. Omit unless the number tells the reader
   * something before they open the section.
   */
  count?: number
}

/**
 * THE RECORD'S SECTIONS, as LINKS rather than as the Radix Tabs primitive.
 *
 * A record page is a server component whose every panel is already rendered on
 * the server; the state that decides which one is showing is a query parameter,
 * exactly like the `?status=` and `?view=` filters everywhere else in this app
 * (§7: the server does the filtering). Written as links it costs no client
 * JavaScript, every section is a real URL a person can bookmark or send to a
 * colleague, the browser's Back button walks the sections, and a floor on the
 * building's plan can point straight at the Units section.
 *
 * The look is the app's own tab language, from `ui/tabs.tsx`: an UNDERLINE, not
 * a pill track, sitting on the strip's own hairline, and the current section
 * carries THREE signals — the 2px bar in the client's colour, the ink stepping
 * up from muted to foreground, and `aria-current="page"` for a screen reader.
 * Never hue alone.
 *
 * OVERFLOW is the thing tab strips get wrong: seven sections do not fit on a
 * 390px phone, and a strip that WRAPS becomes two ragged rows with an underline
 * halfway up the page. So it scrolls on the inline axis, never wraps, and hides
 * its scrollbar.
 */
export const RecordTabs = ({
  label,
  tabs,
}: {
  /** Names the strip for a screen reader: "Sections". */
  label: string
  tabs: RecordTab[]
}) => (
  // no-print: on paper every section is printed (see RecordPanel), so a strip
  // that switches between them is noise.
  <nav aria-label={label} className="no-print min-w-0">
    <ul className="ledger-edge flex w-full flex-nowrap items-stretch gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((tab) => (
        <li key={tab.key} className="shrink-0">
          <Link
            href={tab.href}
            aria-current={tab.current ? "page" : undefined}
            /* scroll={false}: changing section must not throw the reader back to
               the top of the document — the strip is already at the top, and on
               a long record the jump reads as a page reload. */
            scroll={false}
            className={cn(
              "relative flex items-center gap-2 rounded-t-sm px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors duration-150 outline-none pointer-coarse:min-h-11",
              /* The app-wide focus ring, pulled flush: a strip that scrolls is a
                 scroll container on both axes whatever CSS asks for, and the
                 default 2px offset would be clipped away at its edges. */
              "focus-visible:outline-offset-0",
              /* The bar. A pseudo-element rather than a border, so it overlaps
                 the strip's hairline exactly instead of nudging the label up by
                 a pixel; `inset-x-0` compiles to `inset-inline`, so it spans the
                 tab in both directions. `bg-primary` is the CLIENT's colour —
                 never a hex. */
              "after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary after:opacity-0 after:transition-opacity",
              tab.current
                ? "text-foreground after:opacity-100"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {tab.label}
            {tab.count != null && (
              <span
                className={cn(
                  "numeric rounded-chip px-1.5 text-2xs leading-6 tabular-nums",
                  tab.current
                    ? "bg-brand-wash text-brand-ink"
                    : "bg-muted text-muted-foreground"
                )}
              >
                {tab.count}
              </span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  </nav>
)

/**
 * One section's content.
 *
 * Every panel is rendered, and the ones not showing are hidden with
 * `display:none` rather than dropped — which is what keeps THE PRINTED RECORD
 * WHOLE. The unit and the contract are permanent, printable documents (§8.16);
 * a tabbed page that printed only the open section would quietly turn a
 * one-page contract into a third of one. `print:flex` brings every section back
 * on paper, in source order, with the strip that switches them left out.
 *
 * It costs nothing at the database: the page's queries all ran before the first
 * panel was built, and hiding a panel is not what decides whether its data was
 * fetched.
 */
export const RecordPanel = ({
  active,
  id,
  className,
  children,
}: {
  active: boolean
  id?: string
  className?: string
  children: React.ReactNode
}) => (
  <div
    id={id}
    className={cn(
      "min-w-0 flex-col gap-3",
      active ? "flex" : "hidden print:flex",
      className
    )}
  >
    {children}
  </div>
)

export const RecordPage = ({
  back,
  cover,
  title,
  description,
  status,
  actions,
  menu,
  menuLabel,
  facts,
  tabs,
  stats,
  width = "full",
  className,
  children,
}: {
  /** Where this record came from: the list it belongs to. */
  back?: { href: string; label: string }
  /** The record's own header band, above its identity card. Buildings only. */
  cover?: React.ReactNode
  /** The record's own name, as the office writes it. */
  title: React.ReactNode
  /** The context line under the name: an address, a unit, a tenancy. */
  description?: React.ReactNode
  /** The record's state — a <StatusChip>, inline with the name. */
  status?: React.ReactNode
  /** The one or two actions done daily: Edit, Record payment. */
  actions?: React.ReactNode
  /** <DropdownMenuItem>s for everything else, behind one glyph. */
  menu?: React.ReactNode
  menuLabel?: string
  /** Key facts, inline under the name. Four to eight of them. */
  facts?: RecordFact[]
  /** The record's sections: a <RecordTabs> strip. */
  tabs?: React.ReactNode
  /** Three or four key numbers. More than four is a report, not a summary. */
  stats?: RecordStat[]
  /**
   * The content column's measure. `full` — the default — is the column the
   * canvas already sets, and the only value that lines a record page up with
   * the header the chrome prints above it.
   */
  width?: PageWidth
  className?: string
  children: React.ReactNode
}) => (
  <div
    className={cn(
      "flex w-full flex-col gap-3",
      width === "full" ? undefined : cn("mx-auto", pageWidthClass(width)),
      className
    )}
  >
    {back && (
      // no-print: on paper the reader is holding the record, not navigating
      // to it.
      <Link
        href={back.href}
        className="no-print -ms-1 inline-flex w-fit items-center gap-1.5 rounded-md px-1 py-0.5 text-2xs text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none pointer-coarse:min-h-11"
      >
        {/* An arrow is a shape, and a shape cannot be flipped by a logical
            property: it is turned over under RTL, like every other directional
            glyph in the app. */}
        <ArrowLeftIcon className="size-4 shrink-0 rtl:-scale-x-100" aria-hidden />
        {back.label}
      </Link>
    )}

    {cover}

    {/* THE IDENTITY CARD: who this record is, what state it is in, what the
        office does to it, and the handful of facts read at a glance. */}
    <RecordCard as="section" pad="lg" className="gap-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {/* break-words: a record name is user data (a 200-char legal name
                is valid); an unbreakable run must wrap inside the column, not
                widen the page. */}
            <h1 className="heading min-w-0 break-words text-3xl">{title}</h1>
            {status}
          </div>
          {description && (
            <div className="pt-1 text-sm text-muted-foreground">{description}</div>
          )}
        </div>
        {(actions || menu) && (
          /* gap-3: the actions are round pills now (ui/button), and pills set
             edge to edge merge into one shape — the canvas between them is what
             keeps each one a button (founder note 33, the payment page's row). */
          <div className="no-print flex flex-wrap items-center gap-3">
            {actions}
            {menu && <RecordActions label={menuLabel}>{menu}</RecordActions>}
          </div>
        )}
      </div>

      {facts && facts.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-6">
          {facts.map((fact) => (
            <div key={fact.label} className="flex min-w-0 flex-col gap-0.5">
              <dt className="truncate text-2xs text-tertiary-foreground">
                {fact.label}
              </dt>
              {/* break-words: an email or an IBAN is one unbreakable run, and
                  without this it overflows its column and lands on top of the
                  fact beside it. */}
              <dd className="numeric text-sm break-words text-foreground">{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </RecordCard>

    {tabs}

    {stats && stats.length > 0 && (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.tone ? STATUS_TONE_ICONS[stat.tone] : null
          return (
            <RecordCard as="div" key={stat.label} className="gap-1">
              <span className="text-2xs text-tertiary-foreground">{stat.label}</span>
              <span
                className={cn(
                  /* 24px, and it does not step up at xl. An Omani money
                     string is "OMR 12,450.000" — at the 32px rung it overflows
                     a quarter-column at 1366 and BREAKS INSIDE THE NUMBER,
                     which is the one place a line break may never fall. */
                  "numeric flex min-w-0 items-center gap-1.5 text-2xl leading-tight font-semibold tabular-nums",
                  stat.tone ? STAT_TONE_CLASS[stat.tone] : "text-foreground"
                )}
              >
                {/* The glyph rides with the colour, always: a tinted figure on
                    its own is a state told in hue alone. */}
                {Icon && <Icon className="size-5 shrink-0" aria-hidden />}
                {/* No break-words: a figure wraps at its spaces or not at all. */}
                <span className="min-w-0">{stat.value}</span>
              </span>
              {stat.hint && (
                <span className="text-2xs text-tertiary-foreground">{stat.hint}</span>
              )}
            </RecordCard>
          )
        })}
      </div>
    )}

    {children}
  </div>
)
