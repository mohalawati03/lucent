"use client"

import * as React from "react"
import { Direction, Popover } from "radix-ui"
import { useLocale, useTranslations } from "next-intl"
import {
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleAlertIcon,
} from "lucide-react"

import { cn } from "@/lib/utils"
import { inputVariants } from "@/components/ui/input"
import { CONTROL_PANEL, CONTROL_TRIGGER } from "@/components/ui/control"
import { popoverClampClass } from "@/components/shared/overlay"

/**
 * The date field. It replaces `<input type="date">`, which eight files use and
 * which is the single most inconsistent control in the product: Chrome draws a
 * grey OS calendar, Safari draws a stepper, Firefox draws something else again,
 * the placeholder cannot be set, and in Arabic some builds render the picker's
 * own numerals in Eastern digits, which is not how an Omani business document
 * writes a date.
 *
 * TYPED INPUT IS FIRST-CLASS, not a fallback. An experienced clerk entering
 * forty cheques does not reach for a mouse to pick "1 March" forty times: they
 * type 01032026 and move on. So the control is an INPUT with a calendar beside
 * it, not a button that opens a calendar. The field masks digits into
 * dd/mm/yyyy as they arrive (a complete pasted ISO date is also accepted), and
 * commits the moment eight digits make a real day.
 *
 * WESTERN DIGITS IN BOTH LANGUAGES. Every formatter below is built on
 * `<locale>-u-nu-latn`, so an Arabic reader gets Arabic month and weekday names
 * with 0-9 numerals, matching how a contract, a cheque and a municipality
 * receipt are actually written in Muscat.
 *
 * NO TIMEZONE, EVER. A date field is a calendar day, not an instant. Every
 * calculation here goes through Date.UTC and comes back out as a string; a value
 * built from a local Date is how a cheque due on the 1st gets filed on the 31st.
 *
 * NO NEW DEPENDENCY. react-day-picker is not in the workspace and the grid below
 * is ~80 lines, so nothing was added to the bundle for it.
 */

const ISO_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const DAY_MS = 86_400_000

const pad2 = (value: number) => String(value).padStart(2, "0")

const isoOf = (year: number, monthIndex: number, day: number) =>
  `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`

type ParsedDate = { year: number; monthIndex: number; day: number; utc: Date }

/** Strict: it rejects 31/02 and 2026-13-01 rather than rolling them over, which
 *  is what `new Date("2026-02-31")` would quietly do. */
function parseIso(iso: string): ParsedDate | null {
  const match = ISO_PATTERN.exec(iso)
  if (!match) return null
  const year = Number(match[1])
  const monthIndex = Number(match[2]) - 1
  const day = Number(match[3])
  const utc = new Date(Date.UTC(year, monthIndex, day))
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== monthIndex ||
    utc.getUTCDate() !== day
  ) {
    return null
  }
  return { year, monthIndex, day, utc }
}

/** The reader's today, read off their wall clock and then never touched again. */
function todayIso() {
  const now = new Date()
  return isoOf(now.getFullYear(), now.getMonth(), now.getDate())
}

function shiftDays(iso: string, days: number) {
  const parsed = parseIso(iso)
  if (!parsed) return iso
  const next = new Date(parsed.utc.getTime() + days * DAY_MS)
  return isoOf(next.getUTCFullYear(), next.getUTCMonth(), next.getUTCDate())
}

function daysInMonth(year: number, monthIndex: number) {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()
}

/** Month arithmetic clamps the day: 31 March back one month is 28 February,
 *  not 3 March. */
function shiftMonths(iso: string, months: number) {
  const parsed = parseIso(iso)
  if (!parsed) return iso
  const absolute = parsed.year * 12 + parsed.monthIndex + months
  const year = Math.floor(absolute / 12)
  const monthIndex = absolute - year * 12
  return isoOf(year, monthIndex, Math.min(parsed.day, daysInMonth(year, monthIndex)))
}

const displayOf = (iso: string) => {
  const parsed = parseIso(iso)
  return parsed ? `${pad2(parsed.day)}/${pad2(parsed.monthIndex + 1)}/${parsed.year}` : ""
}

/** dd/mm/yyyy as the digits arrive. The separators are DERIVED from the digit
 *  count rather than inserted into the text, so backspace never gets stuck on a
 *  slash the mask would immediately put back. */
function maskTyped(text: string) {
  const trimmed = text.trim()
  // A pasted ISO date passes through untouched; it is unambiguous and an expert
  // copying from a spreadsheet or a URL should not have it mangled.
  if (/^\d{4}-/.test(trimmed)) return trimmed.slice(0, 10)
  const digits = trimmed.replace(/\D/g, "").slice(0, 8)
  let out = digits.slice(0, 2)
  if (digits.length > 2) out += `/${digits.slice(2, 4)}`
  if (digits.length > 4) out += `/${digits.slice(4, 8)}`
  return out
}

function isoFromTyped(text: string): string | null {
  const trimmed = text.trim()
  if (ISO_PATTERN.test(trimmed)) return parseIso(trimmed) ? trimmed : null
  const digits = trimmed.replace(/\D/g, "")
  if (digits.length !== 8) return null
  const candidate = `${digits.slice(4, 8)}-${digits.slice(2, 4)}-${digits.slice(0, 2)}`
  return parseIso(candidate) ? candidate : null
}

type DatePickerProps = {
  /** ISO `yyyy-mm-dd`, or "" for empty — the same string `<input type="date">`
   *  posts, so a migrating form's server action needs no change. */
  value: string
  onValueChange: (value: string) => void
  /** Posts the ISO value under this key via a hidden input. */
  name?: string
  id?: string
  /** Inclusive bounds, ISO. */
  min?: string
  max?: string
  disabled?: boolean
  required?: boolean
  className?: string
  wrapperClassName?: string
  contentClassName?: string
  inputSize?: "sm" | "md" | "default" | "xl"
  /** Required when no visible <label> points at the field. */
  "aria-label"?: string
  "aria-describedby"?: string
  "aria-invalid"?: boolean
  align?: "start" | "center" | "end"
}

function DatePicker({
  value,
  onValueChange,
  name,
  id,
  min,
  max,
  disabled,
  required,
  className,
  wrapperClassName,
  contentClassName,
  inputSize = "default",
  align = "start",
  ...aria
}: DatePickerProps) {
  const t = useTranslations("ui.form")
  const locale = useLocale()
  const direction = Direction.useDirection()

  /* The control pill (founder notes 12 and 15) applies at the form sizes only.
     A caller that ASKED for a size has named a layout the pill cannot serve —
     the filter popover's dense `sm` range, an onboarding `xl` — and the pill
     has exactly one height, so an explicit size is the opt-out. */
  const dressed = inputSize === "default" || inputSize === "md"

  const [open, setOpen] = React.useState(false)
  const [draft, setDraft] = React.useState(() => displayOf(value))
  const [view, setView] = React.useState(() => {
    const parsed = parseIso(value) ?? parseIso(todayIso())
    return { year: parsed?.year ?? 2000, monthIndex: parsed?.monthIndex ?? 0 }
  })
  const [focusIso, setFocusIso] = React.useState(() => value || todayIso())

  const inputRef = React.useRef<HTMLInputElement>(null)
  const gridRef = React.useRef<HTMLDivElement>(null)
  /** The last value this control handed the caller, so its own echo is never
   *  mistaken for an external reset (a form reset, a loaded record). */
  const committed = React.useRef(value)
  /** Focus only moves into the grid when the reader ARROWED inside it, never on
   *  an unrelated re-render — the popover is non-modal, so the field stays
   *  typeable while the calendar is open and a stray focus() would yank the
   *  caret out of it mid-keystroke. Opening is handled by onOpenAutoFocus
   *  instead, which is the one moment the panel is guaranteed to be mounted. */
  const wantsDayFocus = React.useRef(false)

  React.useEffect(() => {
    if (value === committed.current) return
    committed.current = value
    setDraft(displayOf(value))
  }, [value])

  React.useEffect(() => {
    if (!open || !wantsDayFocus.current) return
    wantsDayFocus.current = false
    gridRef.current
      ?.querySelector<HTMLButtonElement>(`[data-day="${focusIso}"]`)
      ?.focus()
  }, [open, focusIso])

  const withinBounds = React.useCallback(
    (iso: string) => !(min && iso < min) && !(max && iso > max),
    [min, max]
  )

  const commit = (next: string) => {
    committed.current = next
    if (next !== value) onValueChange(next)
  }

  const handleTyped = (event: React.ChangeEvent<HTMLInputElement>) => {
    const masked = maskTyped(event.target.value)
    setDraft(masked)
    if (masked === "") {
      commit("")
      return
    }
    const iso = isoFromTyped(masked)
    if (iso && withinBounds(iso)) commit(iso)
  }

  /* On leaving the field the box always shows the real value: a complete typed
     date is normalised to dd/mm/yyyy, and a half-finished or out-of-range one
     reverts rather than sitting there looking like data that was saved. */
  const handleBlur = () => {
    if (draft === "") {
      commit("")
      return
    }
    const iso = isoFromTyped(draft)
    if (iso && withinBounds(iso)) {
      setDraft(displayOf(iso))
      commit(iso)
      return
    }
    setDraft(displayOf(value))
  }

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) return
    const anchor = parseIso(value) ? value : todayIso()
    const parsed = parseIso(anchor)
    if (parsed) setView({ year: parsed.year, monthIndex: parsed.monthIndex })
    setFocusIso(anchor)
  }

  const moveFocus = (iso: string) => {
    const parsed = parseIso(iso)
    if (!parsed) return
    setFocusIso(iso)
    setView({ year: parsed.year, monthIndex: parsed.monthIndex })
    wantsDayFocus.current = true
  }

  const pick = (iso: string) => {
    setDraft(displayOf(iso))
    commit(iso)
    setOpen(false)
  }

  /* Arrow keys follow what the reader SEES. The grid is laid out by the inline
     direction, so in Arabic the week runs right to left and ArrowLeft is the
     next day — which is what every mirrored calendar does and what an Arabic
     reader expects. */
  const handleGridKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const forward = direction === "rtl" ? "ArrowLeft" : "ArrowRight"
    const back = direction === "rtl" ? "ArrowRight" : "ArrowLeft"
    let next: string | null = null

    if (event.key === forward) next = shiftDays(focusIso, 1)
    else if (event.key === back) next = shiftDays(focusIso, -1)
    else if (event.key === "ArrowDown") next = shiftDays(focusIso, 7)
    else if (event.key === "ArrowUp") next = shiftDays(focusIso, -7)
    else if (event.key === "PageDown") next = shiftMonths(focusIso, 1)
    else if (event.key === "PageUp") next = shiftMonths(focusIso, -1)
    else if (event.key === "Home") next = isoOf(view.year, view.monthIndex, 1)
    else if (event.key === "End")
      next = isoOf(view.year, view.monthIndex, daysInMonth(view.year, view.monthIndex))

    if (!next) return
    event.preventDefault()
    moveFocus(next)
  }

  /* Numerals stay Western in Arabic: the numbering-system subtag is the whole
     mechanism, applied once to every formatter this control owns. */
  const bcp47 = `${locale}-u-nu-latn`

  const monthFormat = React.useMemo(
    () => new Intl.DateTimeFormat(bcp47, { month: "long", year: "numeric", timeZone: "UTC" }),
    [bcp47]
  )
  const fullDateFormat = React.useMemo(
    () =>
      new Intl.DateTimeFormat(bcp47, {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }),
    [bcp47]
  )
  const weekdayNames = React.useMemo(() => {
    const format = new Intl.DateTimeFormat(bcp47, { weekday: "narrow", timeZone: "UTC" })
    // 7 January 2024 was a Sunday, and the Omani working week starts on Sunday.
    return Array.from({ length: 7 }, (_, index) =>
      format.format(new Date(Date.UTC(2024, 0, 7 + index)))
    )
  }, [bcp47])

  const today = todayIso()
  const monthLength = daysInMonth(view.year, view.monthIndex)
  const leadingBlanks = new Date(Date.UTC(view.year, view.monthIndex, 1)).getUTCDay()
  const headingId = `${id ?? name ?? "date"}-calendar-month`

  const navButtonClass =
    "flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-brand-wash hover:text-brand-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40 pointer-coarse:size-11"

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Anchor asChild>
        <span
          data-slot="date-field"
          className={cn("relative flex w-full min-w-0 items-center", wrapperClassName)}
        >
          <input
            ref={inputRef}
            id={id}
            data-slot="date-input"
            /* An LTR run so a partly typed "12/" cannot reorder to "/12" under
               the bidi algorithm, but aligned to the FIELD's start edge in both
               scripts (text-end resolves against the input's own ltr
               direction), so a date sits where every other value in the form
               sits. */
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            value={draft}
            onChange={handleTyped}
            onBlur={handleBlur}
            onKeyDown={(event) => {
              // Enter in a text field submits the form implicitly, and no blur
              // fires first, so the normalise-or-revert has to run here too.
              // A complete date has already committed on its eighth digit; this
              // is the guard for the case where a half-typed date would
              // otherwise sit in the box looking like it had been saved.
              if (event.key === "Enter") handleBlur()
            }}
            placeholder={t("dateFormat")}
            disabled={disabled}
            required={required}
            aria-required={required || undefined}
            className={cn(
              "peer numeric text-start rtl:text-end",
              inputVariants({ inputSize }),
              /* THE DRESS: at the form sizes the field is the same h-11
                 borderless pill every closed control wears, so a date standing
                 in a filter row beside a SelectMenu is its twin. It stays a
                 first-class INPUT underneath — the mask, the commit rules and
                 the posting are untouched by what the box looks like. */
              dressed && CONTROL_TRIGGER,
              /* Width is layout, not the dress: a form column stays full. */
              dressed && "w-full",
              /* The dress's 2xs type is 15px; a coarse pointer must stay at 16
                 or iOS zooms the viewport on focus — the same guard
                 inputVariants carries. */
              dressed && "pointer-coarse:text-base",
              // The calendar button's lane, and the error mark's inside it.
              "pe-9",
              className
            )}
            {...aria}
          />
          {/* The ISO string is what posts, never the dd/mm/yyyy the reader sees. */}
          {name && <input type="hidden" name={name} value={value} />}
          <CircleAlertIcon
            aria-hidden
            className="pointer-events-none absolute end-9 hidden size-4 text-destructive-ink peer-aria-invalid:block"
          />
          <Popover.Trigger asChild>
            <button
              type="button"
              disabled={disabled}
              aria-label={t("openCalendar")}
              className="absolute end-1 flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors before:absolute before:-inset-2.5 before:hidden before:content-[''] hover:bg-brand-wash hover:text-brand-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 pointer-coarse:before:block"
            >
              <CalendarIcon aria-hidden className="size-4" />
            </button>
          </Popover.Trigger>
        </span>
      </Popover.Anchor>

      <Popover.Portal>
        <Popover.Content
          data-slot="date-picker-content"
          align={align}
          sideOffset={6}
          /* Radius, hairline, shadow and the fade+zoom entrance are
             CONTROL_PANEL — the one panel dress every pill trigger opens
             (control.ts). The calendar used to zoom at its own 97; it takes
             the dress's entrance now, because two panels that open at two
             zooms is exactly the drift the founder's "same animation as the
             Last 12 months dropdown" note names. The surface stays the
             panel's own OPAQUE popover token and takes no blur: this panel is
             a grid of NUMBERS, and glass is permitted on a popover, never
             behind a figure a reader has to be certain of. */
          className={cn(
            CONTROL_PANEL,
            "no-print z-50 p-3",
            popoverClampClass,
            contentClassName
          )}
          onOpenAutoFocus={(event) => {
            // The focused DAY takes focus, not the panel's first button, so the
            // arrow keys are live the instant the calendar opens. Radix would
            // otherwise land on the previous-month chevron, and the reader's
            // first ArrowRight would walk the header instead of the month.
            // It happens HERE rather than in an effect because this is the one
            // callback that fires with the portal already in the document; the
            // roving tabindex is the selector, so no second copy of "which day
            // is focused" has to be kept in a ref.
            event.preventDefault()
            gridRef.current
              ?.querySelector<HTMLButtonElement>('[data-day][tabindex="0"]')
              ?.focus()
          }}
          onCloseAutoFocus={(event) => {
            // Back to the field rather than to the little calendar button, so
            // the reader can keep typing or tab onward.
            event.preventDefault()
            inputRef.current?.focus()
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label={t("previousMonth")}
              onClick={() =>
                setView(({ year, monthIndex }) =>
                  monthIndex === 0
                    ? { year: year - 1, monthIndex: 11 }
                    : { year, monthIndex: monthIndex - 1 }
                )
              }
              className={navButtonClass}
            >
              {/* The chevrons point the way the MONTHS run, so they swap in
                  Arabic. A transform cannot be logical, hence the one rtl:
                  override. */}
              <ChevronLeftIcon aria-hidden className="size-4 rtl:rotate-180" />
            </button>
            <div id={headingId} className="text-sm font-semibold" aria-live="polite">
              {monthFormat.format(new Date(Date.UTC(view.year, view.monthIndex, 1)))}
            </div>
            <button
              type="button"
              aria-label={t("nextMonth")}
              onClick={() =>
                setView(({ year, monthIndex }) =>
                  monthIndex === 11
                    ? { year: year + 1, monthIndex: 0 }
                    : { year, monthIndex: monthIndex + 1 }
                )
              }
              className={navButtonClass}
            >
              <ChevronRightIcon aria-hidden className="size-4 rtl:rotate-180" />
            </button>
          </div>

          {/* The ledger rule under the weekday band — the same hairline that
              underlines every table header in the product. */}
          <div className="ledger-edge mt-2 grid grid-cols-7 pb-1">
            {weekdayNames.map((name, index) => (
              <abbr
                key={index}
                title={new Intl.DateTimeFormat(bcp47, {
                  weekday: "long",
                  timeZone: "UTC",
                }).format(new Date(Date.UTC(2024, 0, 7 + index)))}
                className="label-caps flex justify-center text-muted-foreground no-underline"
              >
                {name}
              </abbr>
            ))}
          </div>

          <div
            ref={gridRef}
            role="group"
            aria-labelledby={headingId}
            onKeyDown={handleGridKeyDown}
            className="mt-1 grid grid-cols-7"
          >
            {Array.from({ length: leadingBlanks }, (_, index) => (
              <span key={`blank-${index}`} aria-hidden />
            ))}
            {Array.from({ length: monthLength }, (_, index) => {
              const day = index + 1
              const iso = isoOf(view.year, view.monthIndex, day)
              const selected = iso === value
              const isToday = iso === today
              return (
                <button
                  key={iso}
                  type="button"
                  data-day={iso}
                  disabled={!withinBounds(iso)}
                  tabIndex={iso === focusIso ? 0 : -1}
                  aria-pressed={selected}
                  aria-current={isToday ? "date" : undefined}
                  aria-label={fullDateFormat.format(new Date(Date.UTC(view.year, view.monthIndex, day)))}
                  data-today={isToday || undefined}
                  onClick={() => pick(iso)}
                  className={cn(
                    "numeric relative mx-auto flex size-9 cursor-pointer items-center justify-center rounded-md text-sm transition-colors pointer-coarse:size-11",
                    "hover:bg-brand-wash hover:text-brand-ink",
                    "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    /* Chosen is a FILL plus a weight, so it survives greyscale
                       and a colour vision deficiency; aria-pressed carries it
                       to a screen reader. */
                    "aria-pressed:bg-primary aria-pressed:font-semibold aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary aria-pressed:hover:text-primary-foreground",
                    "disabled:pointer-events-none disabled:opacity-40",
                    /* Today is a dot under the numeral — a mark, not a tint, so
                       it can coexist with the chosen day's fill. */
                    "after:absolute after:bottom-1 after:hidden after:size-1 after:rounded-full after:bg-brand-ink after:content-[''] data-today:after:block aria-pressed:after:bg-primary-foreground"
                  )}
                >
                  {day}
                </button>
              )
            })}
          </div>

          <hr className="ledger-rule my-2" />
          <button
            type="button"
            disabled={!withinBounds(today)}
            onClick={() => pick(today)}
            className="flex h-8 w-full cursor-pointer items-center justify-center rounded-md text-sm font-medium text-brand-ink transition-colors hover:bg-brand-wash focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40 pointer-coarse:h-11"
          >
            {t("today")}
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

export { DatePicker }
