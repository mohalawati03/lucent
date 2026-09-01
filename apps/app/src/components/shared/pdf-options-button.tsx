"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { ChevronDownIcon, DownloadIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { LanguageChoice } from "@/components/shared/language-choice"
import {
  popoverClampClass,
  popoverMotionClass,
  useOverlayExit,
} from "@/components/shared/overlay"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  CONTROL_PANEL,
  CONTROL_SEGMENT_ITEM,
  CONTROL_SEGMENT_TRACK,
} from "@/components/ui/control"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"
import type { Locale } from "@/i18n/config"
import {
  DEFAULT_PDF_PAGE,
  type PdfOrientation,
  type PdfPageOptions,
  type PdfPaperSize,
} from "@/lib/pdf/page-options"
import { cn } from "@/lib/utils"

/**
 * The PDF options control (phase 5, B): every PDF download button in the app
 * opens this small popover instead of firing blind, offering LANGUAGE, then
 * orientation (portrait/landscape) and paper size (A4/Letter) before the
 * document renders. The choice rides the existing PDF routes as
 * `?lang=&orientation=&size=` — parsed there against strict allowlists.
 *
 * ── LANGUAGE IS A ROW NOW, NOT A FOOTNOTE (founder: "in the pages other than
 *    the owner view portal, when printing, there is no arabic option") ───────
 * Every PDF route has always accepted `?lang=`; only two surfaces (the two
 * report exports) ever offered it, and they offered it as a small grey
 * underlined text link BELOW the download button — a second link, easy to miss
 * and impossible to find if the only language you read is the one it was not
 * written in. It is the FIRST row of this panel now: a Segmented pair wearing
 * the same brand dress as Orientation and Paper, labelled with ENDONYMS —
 * each language naming itself in its own script — so a reader who reads only
 * Arabic can find the Arabic without reading English first. The old
 * `secondary` prop and its grey link are gone with it, and with them the
 * grows-from-start underline that dressed only that link. One affordance, on
 * every download in the app; anything less and the founder's most important
 * feature is a thing you have to already know about.
 *
 * ── WHY LANGUAGE IS NOT REMEMBERED ──────────────────────────────────────────
 * Orientation and paper ARE remembered per document kind in localStorage: they
 * are properties of the office's PRINTER, and the office that always prints
 * receipts on Letter should set it once. Language is not a printer setting —
 * it belongs to the person the paper is handed to, and it changes from one
 * document to the next. A remembered language is precisely how an Arabic
 * receipt gets handed to every tenant for months because of one English copy
 * somebody printed in March. So `lang` lives in component state only, seeded
 * from `defaultLang`.
 *
 * ── defaultLang IS THE DOCUMENT'S LANGUAGE, NOT THE VIEWER'S ────────────────
 * The prop is REQUIRED, so no new download can quietly ship without a
 * considered default. Each call site passes what its route would have chosen
 * with no `?lang=` at all: the viewer's locale for a contract, a report or an
 * owner statement, and the RECIPIENT's language wherever the surface knows it
 * (the client org's language on a Lucent invoice). That per-recipient
 * intelligence lives in the routes; a blind `?lang=<viewer>` from this panel
 * would have silently overruled it.
 *
 * Copies and colour are deliberately absent, with one honest microcopy line in
 * their place: a web page cannot set printer copies or force monochrome; those
 * live in the browser's print dialog. Pretending otherwise would be a control
 * that does nothing.
 *
 * The popover mechanics (outside pointerdown + Escape, end-aligned panel,
 * viewport clamp) mirror the ListToolbar filter popover so the two floating
 * surfaces feel like one system.
 */

export type PdfLink = {
  /** The PDF route URL. Any `lang`, `orientation` or `size` already on it is
   *  overwritten by the panel's own choice, so a call site may leave them off. */
  href: string
  label: string
}

/* THE CHOSEN OPTION IS THE ORG'S OWN COLOUR (founder note 38, restating the
   brand-colour law): an active/selected fill is --primary — the same runtime
   token the header's search circle paints, so it re-themes with the office —
   never the near-black ink pill the Segmented primitive defaults to. The two
   spellings that carry it (the track's sliding pill, reached as its first
   span, and the item's own aria-pressed fallback) moved to ui/control.ts as
   CONTROL_SEGMENT_TRACK / CONTROL_SEGMENT_ITEM the moment a SECOND surface
   needed the identical row: the share surfaces mint a link in a language, and
   a language row dressed even slightly differently there would read as a
   different kind of control. All THREE rows here wear it, and the language row
   wears it by importing the same component the share surfaces do
   (shared/language-choice). */

const STORAGE_PREFIX = "lucent:pdf-options:"

/** The gap between the trigger and a viewport-anchored panel, and that panel's
 *  minimum margin from the viewport edge. */
const FLOAT_GAP = 8

const isSize = (v: unknown): v is PdfPaperSize => v === "A4" || v === "LETTER"
const isOrientation = (v: unknown): v is PdfOrientation =>
  v === "portrait" || v === "landscape"

/** useLayoutEffect measures DOM and has nothing to do on the server; the swap
 *  silences the SSR pass without changing client behaviour (ui/segmented). */
const useIsoLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect

/**
 * Append the chosen page options to a PDF route URL.
 *
 * `set`, never `append`, and language is set the same way as the rest: the two
 * report exports bake a `?lang=` into the href they hand in, and a second
 * `lang` on the query string would leave the route reading whichever one
 * `searchParams.get()` returned first. The reader's choice must win outright.
 */
const withPageOptions = (
  href: string,
  options: PdfPageOptions,
  lang: Locale
): string => {
  const [path, query = ""] = href.split("?")
  const params = new URLSearchParams(query)
  params.set("lang", lang)
  params.set("orientation", options.orientation)
  params.set("size", options.size)
  return `${path}?${params.toString()}`
}

export const PdfOptionsButton = ({
  kind,
  primary,
  defaultLang,
  defaultOrientation = "portrait",
  variant = "outline",
  size,
  disabled = false,
  float = false,
  ariaLabel,
  labelClassName,
  className,
}: {
  /** Stable per-document storage key ("report", "contract", "receipt", "statement"). */
  kind: string
  primary: PdfLink
  /**
   * The language this document is naturally issued in — what its route would
   * choose with no `?lang=` at all. Required: see the note above. The viewer's
   * locale for a contract, a report or a statement; the recipient's language
   * wherever the surface already holds it.
   */
  defaultLang: Locale
  /** The document's own default; reports are landscape, everything else portrait. */
  defaultOrientation?: PdfOrientation
  variant?: "outline" | "default" | "ghost"
  size?: "sm" | "default"
  disabled?: boolean
  /**
   * Anchor the panel to the VIEWPORT (a fixed layer on <body>) instead of
   * absolutely inside this button's own box. For a trigger that sits inside a
   * surface which CLIPS its content — a table row action: shared/table-scroller
   * closes its card with `overflow-x-clip overflow-y-clip`, and the admin
   * invoices table with `overflow-x-auto`, so an in-flow panel would open into
   * a cut edge on the last rows. See the placement note below.
   */
  float?: boolean
  /** Accessible name for the trigger, where the visible label may be hidden. */
  ariaLabel?: string
  /** Classes for the trigger's visible label (a row action hides it below sm). */
  labelClassName?: string
  className?: string
}) => {
  const t = useTranslations("pdfOptions")

  // The remembered choice is read lazily on the first client render. The
  // server never reads localStorage and renders only the closed trigger —
  // the options are visible only inside the popover, which cannot be open
  // during hydration — so the two renders can never disagree on markup.
  const [options, setOptions] = React.useState<PdfPageOptions>(() => {
    const defaults: PdfPageOptions = {
      size: DEFAULT_PDF_PAGE.size,
      orientation: defaultOrientation,
    }
    if (typeof window === "undefined") return defaults
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${kind}`)
      if (!raw) return defaults
      const parsed = JSON.parse(raw) as Partial<PdfPageOptions>
      return {
        size: isSize(parsed.size) ? parsed.size : defaults.size,
        orientation: isOrientation(parsed.orientation)
          ? parsed.orientation
          : defaults.orientation,
      }
    } catch {
      // A malformed stored value simply falls back to the document default.
      return defaults
    }
  })
  /* Deliberately NOT persisted, and deliberately not the viewer's locale: the
     document's own language, held for as long as this panel is on screen and
     no longer. See the note at the top of the file. */
  const [lang, setLang] = React.useState<Locale>(defaultLang)
  const [open, setOpen] = React.useState(false)
  /* THE EXIT (founder: this menu "vanishes" instead of closing). The panel was
     a bare `{open && <div/>}`, so the node left the tree in the same tick the
     state flipped and `data-[state=closed]:animate-out` had nothing left to
     paint — the entrance was the only half anyone ever saw. `useOverlayExit`
     is Radix Presence's contract for a hand-rolled panel: it keeps the SAME
     node mounted for one full exit, re-stamped `data-state="closed"`, and
     drops it when the animation is done (immediately under reduced motion,
     where there is no animation to wait for). */
  const exit = useOverlayExit(open)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const panelRef = React.useRef<HTMLDivElement>(null)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const panelId = React.useId()
  const [spot, setSpot] = React.useState<{ top: number; end: number } | null>(null)

  const update = (patch: Partial<PdfPageOptions>) => {
    setOptions((prev) => {
      const next = { ...prev, ...patch }
      try {
        window.localStorage.setItem(`${STORAGE_PREFIX}${kind}`, JSON.stringify(next))
      } catch {
        // Storage full or blocked: the choice still applies for this popover.
      }
      return next
    })
  }

  /* PLACING A FLOATING PANEL, in the panel's own writing direction.
     `insetInlineEnd` is measured rather than guessed: the distance from the
     viewport's inline-end edge to the trigger's inline-end edge, which is
     `left` under RTL and `innerWidth - right` under LTR — so the panel keeps
     the end alignment it has everywhere else, in both directions, without a
     mirrored class. It flips ABOVE the trigger when the room below cannot hold
     it and the room above is greater; popoverClampClass caps the height and
     lets the panel scroll when neither side is enough. The state is identity
     stable, so a scroll listener re-measuring on every frame does not
     re-render on every frame. */
  const place = React.useCallback(() => {
    const trigger = triggerRef.current
    const panel = panelRef.current
    if (!trigger || !panel) return
    const box = trigger.getBoundingClientRect()
    const rtl = window.getComputedStyle(panel).direction === "rtl"
    const height = panel.offsetHeight
    /* THE VIEWPORT A FIXED PANEL ACTUALLY LIVES IN is the root element's client
       box, not `window.inner*`: innerWidth/innerHeight COUNT the classic
       scrollbar Windows still paints, while a position:fixed inset resolves
       against the box inside it — the same box getBoundingClientRect measures
       in. Mixing the two lands the panel a scrollbar width (~15px) off the
       trigger's end edge on every scrolling page, which is every table this
       control floats out of. Both axes read from one box so the flip test and
       the placement are stated in the same units. */
    const viewW = document.documentElement.clientWidth
    const viewH = document.documentElement.clientHeight
    const below = viewH - box.bottom - FLOAT_GAP
    const flip = below < height && box.top - FLOAT_GAP > below
    const top = flip
      ? Math.max(FLOAT_GAP, box.top - FLOAT_GAP - height)
      : box.bottom + FLOAT_GAP
    const end = Math.max(FLOAT_GAP, rtl ? box.left : viewW - box.right)
    setSpot((prev) =>
      prev && prev.top === top && prev.end === end ? prev : { top, end }
    )
  }, [])

  /* Pre-paint, so the panel's first frame is already in the right place, and
     re-measured while it is open: a scroll anywhere (capture, so a scrolling
     ancestor counts as well as the page) or a resize moves the trigger out
     from under it. */
  useIsoLayoutEffect(() => {
    if (!float || !exit.mounted) return
    place()
    const follow = () => place()
    window.addEventListener("scroll", follow, true)
    window.addEventListener("resize", follow)
    return () => {
      window.removeEventListener("scroll", follow, true)
      window.removeEventListener("resize", follow)
    }
  }, [float, exit.mounted, place])

  /* THE PRICE OF THE PORTAL, PAID. An in-flow panel sits right after its
     trigger, so Tab walks straight into it; a panel on <body> does not, and a
     keyboard reader would have had to tab past the whole page to reach the
     options. So a floating panel takes focus when it opens (it is a dialog,
     and this is what a dialog does) and Escape hands focus back to the
     trigger, which the handler below already did. `aria-controls` names it
     either way, because the two are no longer neighbours in the tree. */
  React.useEffect(() => {
    if (!float || !open) return
    panelRef.current?.focus()
  }, [float, open])

  /* Close on outside pointerdown or Escape (the ListToolbar popover contract).
     A floating panel is NOT inside `rootRef` any more — it hangs off <body> —
     so it is asked separately, or the first click inside it would close it. */
  React.useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (rootRef.current?.contains(target)) return
      if (panelRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  const panel = exit.mounted ? (
    <div
      ref={panelRef}
      id={panelId}
      role="dialog"
      aria-label={t("title")}
      /* Focusable only as a target, never as a Tab stop of its own; see the
         focus note above. */
      tabIndex={float ? -1 : undefined}
      data-slot="pdf-options-panel"
      /* The panel wears CONTROL_PANEL — the one popover dress — with
         popoverMotionClass restating the motion in BOTH directions after
         it, because CONTROL_PANEL's closed half stops at
         `animate-out fade-out-0` and never zooms back.

         data-state is now the LIVE state rather than a pinned "open": it
         reads "open" on mount so the entrance fires exactly as before, then
         flips to "closed" on the same node, which restarts the animation as
         the exit. useOverlayExit is what holds the node in the tree for
         that exit. */
      data-state={exit.state}
      style={
        float
          ? {
              top: spot?.top ?? 0,
              insetInlineEnd: spot?.end ?? 0,
              /* The one frame before the first measurement lands: present in
                 the layout so it CAN be measured, invisible so it is never
                 seen in the wrong corner. */
              visibility: spot ? undefined : "hidden",
            }
          : undefined
      }
      className={cn(
        CONTROL_PANEL,
        popoverMotionClass,
        "no-print flex w-72 flex-col gap-3 p-4 outline-none",
        float ? "fixed z-50" : "absolute end-0 top-full z-30 mt-2",
        /* On the way out it is a picture, not a control: a panel still
           fading must not swallow the click aimed at what is under it,
           nor the click that reopens the trigger. */
        exit.closing && "pointer-events-none",
        popoverClampClass
      )}
    >
      {/* LANGUAGE FIRST, and out of the shared component now: the same row,
          the same endonyms and the same dress the share surfaces offer, so a
          reader meets one control rather than two inventions of it. */}
      <LanguageChoice value={lang} onChange={setLang} />

      <div className="flex flex-col gap-1.5">
        <span className="label-caps text-muted-foreground">{t("orientation")}</span>
        <Segmented
          aria-label={t("orientation")}
          className={cn("w-full", CONTROL_SEGMENT_TRACK)}
        >
          <SegmentedItem
            type="button"
            aria-pressed={options.orientation === "portrait"}
            onClick={() => update({ orientation: "portrait" })}
            className={CONTROL_SEGMENT_ITEM}
          >
            {t("portrait")}
          </SegmentedItem>
          <SegmentedItem
            type="button"
            aria-pressed={options.orientation === "landscape"}
            onClick={() => update({ orientation: "landscape" })}
            className={CONTROL_SEGMENT_ITEM}
          >
            {t("landscape")}
          </SegmentedItem>
        </Segmented>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="label-caps text-muted-foreground">{t("paper")}</span>
        <Segmented
          aria-label={t("paper")}
          className={cn("w-full", CONTROL_SEGMENT_TRACK)}
        >
          <SegmentedItem
            type="button"
            aria-pressed={options.size === "A4"}
            onClick={() => update({ size: "A4" })}
            className={CONTROL_SEGMENT_ITEM}
          >
            {t("a4")}
          </SegmentedItem>
          <SegmentedItem
            type="button"
            aria-pressed={options.size === "LETTER"}
            onClick={() => update({ size: "LETTER" })}
            className={CONTROL_SEGMENT_ITEM}
          >
            {t("letter")}
          </SegmentedItem>
        </Segmented>
      </div>

      {/* Honest microcopy: copies and colour belong to the browser's print
          dialog — a website cannot set them. */}
      <p className="text-xs leading-relaxed text-muted-foreground">{t("printNote")}</p>

      <a
        href={withPageOptions(primary.href, options, lang)}
        target="_blank"
        rel="noreferrer"
        /* The file is in the chosen language, so the link that fetches it says
           so — the one place the choice can be stated to a machine. */
        hrefLang={lang}
        onClick={() => setOpen(false)}
        className={cn(buttonVariants({ size: "sm" }), "w-full")}
      >
        <DownloadIcon aria-hidden />
        {t("download")}
      </a>
    </div>
  ) : null

  return (
    <div ref={rootRef} className={cn("relative inline-flex", className)}>
      <Button
        ref={triggerRef}
        type="button"
        variant={variant}
        size={size}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={exit.mounted ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
        className="w-full"
      >
        <DownloadIcon aria-hidden />
        <span className={labelClassName}>{primary.label}</span>
        <ChevronDownIcon aria-hidden className="size-3.5 opacity-70" />
      </Button>

      {/* A floating panel is rendered onto <body>, where no ancestor's clip,
          overflow or stacking context can cut it; every other call site keeps
          the in-flow panel it has always had. `exit.mounted` is only ever true
          after a click, so the portal never runs on the server. */}
      {float && panel && typeof document !== "undefined"
        ? createPortal(panel, document.body)
        : panel}
    </div>
  )
}
