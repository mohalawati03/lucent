import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * The showcase's own scaffolding — the frame the specimens hang in, not part of
 * the design system it documents.
 *
 * Server-safe by design (no "use client"): the page is a server component and
 * only the sections that genuinely need state become islands, so the reference
 * document itself ships no JavaScript.
 *
 * Everything here obeys the same rules as the primitives it frames: logical
 * properties only, nothing below the 15px body floor except the deliberate
 * 12px identifier labels, no colour at rest, and the ledger rule wherever a
 * title needs an underline.
 */

/**
 * The two-column type specimens, pinned per SCRIPT rather than borrowed from the
 * workspace — and finding out why is one of this page's more useful results.
 *
 * `dir` and `lang` on a wrapper are not enough. The app resolves
 * `--font-stack-sans` and `--leading-ui` on <html>, and `font-family` and a
 * unitless `line-height` are both inherited as COMPUTED values, so redefining
 * those variables on a DESCENDANT under `[dir="rtl"]` changes the variable and
 * nothing else:
 *
 *   - in the ENGLISH workspace an Arabic subtree keeps Inter's Latin-first
 *     stack, so its glyphs come from Inter's metric-matched Arial fallback, at
 *     Latin leading;
 *   - in the ARABIC workspace the mirror problem is worse, because there is no
 *     `[dir="ltr"]` rule to restore the Latin values — a Latin subtree inherits
 *     `--leading-ui: 1.85` and would have contradicted its own "1.5" label.
 *
 * So each column names its own family and its own leading outright. The numbers
 * are the two the brief specifies, and the families come from the next/font
 * variables the root layout always stamps, so the panels read identically in
 * either workspace and the labels are true in both.
 */
export const latinType = "font-[family-name:var(--font-latin)] leading-[1.5]"
export const arabicType = "font-[family-name:var(--font-arabic)] leading-[1.85]"

/** Size specimens are one line, so leading is not what they are showing; and
 *  `heading` / `label-caps` set their own leading on the element already. */
export const latinFont = "font-[family-name:var(--font-latin)]"
export const arabicFont = "font-[family-name:var(--font-arabic)]"

/**
 * A titled block inside a section, with THE LEDGER RULE under its title — the
 * signature in the place the brief names first.
 */
export const Block = ({
  id,
  title,
  note,
  aside,
  children,
  className,
}: {
  id?: string
  title: string
  note?: React.ReactNode
  /** A caveat or a deprecation, rendered at the inline end of the title row. */
  aside?: React.ReactNode
  children: React.ReactNode
  className?: string
}) => (
  <section id={id} className={cn("flex scroll-mt-16 flex-col gap-4", className)}>
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <h3 className="heading text-lg">{title}</h3>
        {aside}
      </div>
      {note && (
        <p className="max-w-prose text-sm text-muted-foreground">{note}</p>
      )}
      <hr className="ledger-rule" />
    </div>
    {children}
  </section>
)

/**
 * The Latin code identifier that names a primitive or a prop.
 *
 * `dir="ltr"` here is not decoration, it is a correctness fix found on this
 * page. A code fragment is Latin, and the bidi algorithm reorders its NEUTRAL
 * characters to suit the paragraph around them, so in the Arabic workspace
 * `variant="primary"` rendered as `"variant="primary` and `asChild + <Link>` as
 * `<asChild + <Link>` — quotes and angle brackets taking the direction of the
 * run they sat in. Pinning the run to LTR makes an identifier read as the thing
 * a reader would actually type, in either language.
 *
 * `w-fit` keeps the pinned box from stretching across the column, which would
 * drag its text to the column's far edge; the wrapper's `text-start` is what
 * puts the box itself against the reader's own starting edge.
 */
const Identifier = ({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) => (
  <code
    dir="ltr"
    className={cn(
      "w-fit max-w-full font-mono text-2xs leading-normal break-words",
      className
    )}
  >
    {children}
  </code>
)

/**
 * One specimen: the code identifier that produces it, an optional plain-language
 * caption, and the thing itself.
 *
 * The identifier is 12px and monospaced ON PURPOSE and is the one exception to
 * the 15px floor on this page: it is a label, in the same class as `label-caps`
 * and a table heading, and it is never prose. The caption beside it is body text
 * and sits at the floor.
 */
export const Spec = ({
  code,
  caption,
  children,
  className,
  contentClassName,
}: {
  code?: string
  caption?: React.ReactNode
  children?: React.ReactNode
  className?: string
  contentClassName?: string
}) => (
  <div className={cn("flex min-w-0 flex-col gap-2 text-start", className)}>
    {(code || caption) && (
      <div className="flex flex-col gap-0.5">
        {code && (
          <Identifier className="font-medium text-foreground">{code}</Identifier>
        )}
        {caption && (
          <span className="text-sm text-muted-foreground">{caption}</span>
        )}
      </div>
    )}
    {children && <div className={cn("min-w-0", contentClassName)}>{children}</div>}
  </div>
)

/** A group heading inside a block: the `label-caps` utility doing its job. */
export const GroupLabel = ({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) => (
  <h4 className={cn("label-caps text-muted-foreground", className)}>
    {children}
  </h4>
)

/**
 * The surface a specimen sits on. A card, because a primitive at rest has to be
 * judged against the surface it will actually live on (a field is Cloud on
 * Parchment, and on the page itself it would be Cloud on Cloud).
 */
export const Panel = ({
  children,
  className,
  padded = true,
}: {
  children: React.ReactNode
  className?: string
  padded?: boolean
}) => (
  <div
    className={cn(
      "rounded-lg border border-border bg-card",
      padded && "p-4",
      className
    )}
  >
    {children}
  </div>
)

/**
 * A quiet annotation: a decision, a caveat, a rule. Neutral by default because
 * only problems get colour (§6); `tone="warning"` is for the places on this page
 * that genuinely are a problem — the review gate, a deprecation, and the handful
 * of findings the page is reporting back.
 */
export const Note = ({
  icon,
  children,
  tone = "neutral",
  className,
}: {
  icon?: React.ReactNode
  children: React.ReactNode
  tone?: "neutral" | "warning"
  className?: string
}) => (
  <p
    className={cn(
      "flex items-start gap-2 rounded-md border px-3 py-2 text-sm",
      tone === "neutral"
        ? "border-border bg-muted/60 text-muted-foreground"
        : "border-overdue-surface bg-overdue-surface text-overdue",
      className
    )}
  >
    {icon && <span className="mt-0.5 shrink-0 [&>svg]:size-4">{icon}</span>}
    <span className="min-w-0">{children}</span>
  </p>
)

/**
 * A row of small specimens that wraps rather than scrolls, so nothing on this
 * page can widen the document at 390px.
 */
export const Rail = ({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) => (
  <div className={cn("flex flex-wrap items-end gap-x-6 gap-y-4", className)}>
    {children}
  </div>
)

/**
 * The palette swatch. The CHIP shows the live token, so it repaints with the
 * palette the reader is in; the value beside it is the LIGHT palette's, written
 * exactly as globals.css declares it, which is where the warm base is specified
 * and therefore what the founder is checking. Every dark counterpart is re-tuned
 * per token rather than inverted, and the chip is the proof of it.
 */
export const Swatch = ({
  chipClassName,
  token,
  utility,
  value,
  role,
  /** A text token: show a specimen in both scripts instead of a filled chip. */
  specimen,
}: {
  chipClassName: string
  token: string
  utility: string
  value: string
  role: string
  specimen?: boolean
}) => {
  /**
   * Is the value technical (a hex, a colour function) rather than a translated
   * phrase? It decides one thing, and it is another real bidi bug found here.
   *
   * `#` is a bidi ET character: beside a DIGIT it joins the number and stays
   * put, but beside a LETTER it falls back to the paragraph direction. So the
   * Arabic workspace rendered `#131B26` correctly and `#EDE7DA` as `EDE7DA#` —
   * one field formatted two different ways, decided by nothing more than
   * whether the first hex digit happened to be a letter. Pinning the technical
   * values to LTR makes every one of them read as written, while the brand
   * rows' value is a translated sentence ("Set per client at runtime") and has
   * to keep the paragraph's own direction. Hence a test rather than a constant.
   */
  const technical = /[#(]/.test(value)

  return (
    <div className="flex min-w-0 items-start gap-3">
      {specimen ? (
        /* A text token cannot be judged as a filled block, so it is judged as
           text: two Latin letters and one Arabic, on the surface the tone will
           actually be read on. The status tones pass their own wash here, which
           is how the wash-and-ink PAIR gets shown rather than the wash alone. */
        <span
          aria-hidden
          className={cn(
            "flex size-11 shrink-0 items-center justify-center gap-1 rounded-sm border border-border bg-card text-base font-semibold",
            chipClassName
          )}
        >
          <span>Aa</span>
          <span>ص</span>
        </span>
      ) : (
        <span
          aria-hidden
          className={cn(
            "size-11 shrink-0 rounded-sm border border-border",
            chipClassName
          )}
        />
      )}
      {/* text-start so the pinned-LTR identifiers below still stack against the
          reader's own starting edge rather than jumping to the left in Arabic. */}
      <div className="flex min-w-0 flex-col gap-0.5 text-start">
        <Identifier className="font-medium text-foreground">{token}</Identifier>
        <Identifier className="text-muted-foreground">{utility}</Identifier>
        <span
          dir={technical ? "ltr" : undefined}
          className="numeric w-fit max-w-full font-mono text-2xs leading-normal text-muted-foreground"
        >
          {value}
        </span>
        <span className="pt-1 text-sm text-muted-foreground">{role}</span>
      </div>
    </div>
  )
}
