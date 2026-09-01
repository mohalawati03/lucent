import { CircleAlertIcon, MailCheckIcon } from "lucide-react"

import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

/**
 * The pieces every door shares. Presentational only — no server API, no client
 * state — so the server pages and the client forms inside them can both import
 * this module. (`auth-shell.tsx` cannot be that module: it reads the org, the
 * locale and the message catalogue on the server.)
 */

/**
 * The card's heading block. Usually the shell renders it from the page, but a
 * form that changes what the screen IS — sign-in becoming "check your email" —
 * renders its own, so the heading and the body can never disagree.
 */
export const AuthCardHeading = ({
  title,
  description,
  mark,
}: {
  title: string
  description?: string
  /**
   * A glyph above the heading, on a plate of the office's own brand wash: what
   * this screen IS, said as a shape. Never a status hue — a step-up is not a
   * problem and an invitation is not a warning — so the plate is the client's
   * colour and the shape carries the meaning.
   */
  mark?: React.ReactNode
}) => (
  <div className="flex flex-col gap-4">
    {mark && (
      <span
        aria-hidden
        className="flex size-12 items-center justify-center rounded-2xl bg-brand-wash text-brand-ink"
      >
        {mark}
      </span>
    )}
    <div className="flex flex-col gap-1.5">
      <h1 className="heading text-2xl">{title}</h1>
      {description && <p className="text-sm text-muted-foreground">{description}</p>}
    </div>
  </div>
)

/**
 * What the door says back — a wrong password, an expired link, or a link on its
 * way.
 *
 * It replaces a quiet grey <p> that carried BOTH: "that email and password do
 * not match" and "check your email" were the same 15px muted sentence in the
 * same slot, so the only difference between a failure and a success was the
 * words. Here a failure is a destructive wash with destructive ink and an alert
 * glyph, and a message on its way is the office's own brand wash with an
 * envelope — three signals each (surface, ink, glyph), never colour alone (§ 8%
 * of men here have a colour vision deficiency).
 *
 * The wash-and-ink pairings are the app's own measured ones: `--destructive-ink`
 * clears 4.5:1 on the 10% destructive fill in both palettes, and `--brand-ink`
 * is fitted by contrast.ts against the wash made of the same brand, so a pale
 * office keeps a legible notice.
 *
 * ── how it is announced ─────────────────────────────────────────────────────
 *
 * The visible box is `aria-hidden` and the words are ALSO rendered into a
 * permanently mounted sr-only live region (`AuthLiveRegion`). A live region
 * inserted in the same tick as its first message is a region the screen reader
 * was never watching; the alternative — keeping the visible box mounted and
 * empty — spends a blank row of the card on every form with nothing to say.
 * This way the announcement is reliable and the layout stays quiet.
 */
export const AuthNotice = ({
  tone,
  announce = false,
  children,
  className,
}: {
  /** `error` is a refusal; `sent` is a message on its way. */
  tone: "error" | "sent"
  /**
   * Set when the notice is part of the page as SERVED rather than a reply to
   * something the reader just did — an expired invitation, say. Then it is read
   * in document order like any other sentence and needs no live region, so the
   * `aria-hidden` below (which exists only to stop the announced copy being read
   * twice) would wrongly silence it.
   */
  announce?: boolean
  children: React.ReactNode
  className?: string
}) => {
  const Icon = tone === "error" ? CircleAlertIcon : MailCheckIcon

  return (
    <div
      aria-hidden={announce ? undefined : true}
      className={cn(
        "flex items-start gap-2.5 rounded-lg px-3.5 py-3 text-sm",
        tone === "error" ? "bg-destructive/10 text-destructive-ink" : "bg-brand-wash text-brand-ink",
        className
      )}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0">{children}</span>
    </div>
  )
}

/**
 * The announcement itself. Mounted unconditionally by every auth form — empty
 * until there is something to say — so the assistive technology is already
 * watching the node when the message arrives.
 */
export const AuthLiveRegion = ({ message }: { message: string | null }) => (
  <span aria-live="polite" className="sr-only">
    {message}
  </span>
)

/** A labelled field. Six forms were each spelling the same three lines. */
export const AuthField = ({
  id,
  label,
  hint,
  children,
}: {
  id: string
  label: string
  /** Said BEFORE the control, so it is read before the field is filled. */
  hint?: string
  children: React.ReactNode
}) => (
  <div className="flex flex-col gap-1.5">
    <Label htmlFor={id}>{label}</Label>
    {/* Given the id `{id}-hint` so the control can name it in
        `aria-describedby`; it is also placed BEFORE the field, so a screen
        reader hears the rule while there is still time to obey it. */}
    {hint && (
      <p id={`${id}-hint`} className="text-2xs text-tertiary-foreground">
        {hint}
      </p>
    )}
    {children}
  </div>
)

/**
 * The seam between two ways in. A hairline with the word set on the card, so
 * "sign in with a password" and "have a link emailed" read as two choices
 * rather than as a button and its afterthought.
 */
export const AuthDivider = ({ label }: { label: string }) => (
  <div className="flex items-center gap-3" aria-hidden>
    <span className="h-px flex-1 bg-hairline" />
    <span className="text-2xs text-tertiary-foreground">{label}</span>
    <span className="h-px flex-1 bg-hairline" />
  </div>
)
