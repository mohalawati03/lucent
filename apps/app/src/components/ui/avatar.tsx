/* eslint-disable @next/next/no-img-element -- avatars come from a PUBLIC
   Supabase storage bucket whose host is per-deployment, so next/image would need
   a remotePatterns entry per environment, and they are already served at their
   display size (24-96px), so the optimiser has nothing to save. The same reason
   OrgLogo and LogoField use a bare img. */
import { cn } from "@/lib/utils"
import { initialsOf } from "@/lib/settings/avatar"

/**
 * A person's face, or their initials when they have not set one (§8.12, #10).
 *
 * ── why this is a server component with no JavaScript ───────────────────────
 *
 * Avatars appear in lists: a roster, an organisation tree, notification rows,
 * uploader lines. Shipping a client component per row to handle "the image
 * failed to load" would cost more than the images do. Instead the initials are
 * a LAYER UNDER the picture: while the picture loads, and if it never arrives,
 * the initials are what is on screen.
 * No state, no effect, no hydration, and it degrades correctly with JS off.
 *
 * ── why alt is empty by default ────────────────────────────────────────────
 *
 * In every place this is used the person's NAME is already rendered beside it,
 * so an `alt` of the name makes a screen reader say it twice. The image is
 * decorative there and says so. `alt` is a real prop for the rare case where
 * the avatar stands alone (pass the name and it is announced once).
 *
 * ── THE FALLBACK IS A PASTEL OF THE ORG'S PRIMARY, AND IT IS NOT NEGOTIABLE
 *    AT THE CALL SITE (founder, this round) ─────────────────────────────────
 *
 * The founder has sent the default face back twice now, and both times the
 * report was the same shape: "you fixed one and missed the other" — the rail's
 * foot avatar and the profile field's avatar disagreeing about what a faceless
 * person looks like. The cause was structural rather than a missed file. The
 * fill lived on the FRAME, the frame is what takes the caller's `className`,
 * and `cn` lands the caller's string last — so any call site that passed a tint
 * simply won, and "the treatment" was whatever each caller happened to import.
 * Four of them pass one today: the rail foot, the profile field, the roster and
 * the organisation tree.
 *
 * So the fallback is its OWN LAYER now: an opaque plate filling the frame,
 * under the picture and over whatever the frame is wearing. `className` still
 * dresses the FRAME, which is what a caller legitimately wants it for (size,
 * ring, position, the rail's collapse override), and can no longer redefine the
 * fallback by accident. The two faces the founder named are therefore the same
 * face by construction rather than by four files agreeing. A caller that
 * genuinely needs a different plate has to say so out loud, in `plateClassName`.
 *
 * THE COLOUR. A light tint of the org's PRIMARY over the surface it stands on —
 * `color-mix(in oklab, var(--primary) 12%, var(--card))` BY DAY. The dial has
 * now been walked three times: 20% read barely branded on the white card, 30%
 * went the other way and came back as TOO DARK, 18% came back as STILL TOO DARK
 * (founder, this round), so it rests at 12 — a soft brand pastel, unmistakably
 * tinted and unmistakably light. The NIGHT recipe stays at the 20% the founder
 * signed off, untouched by all three moves: that is why the expression is split
 * into a light value and a `dark:` twin at all.
 *
 * THE INITIALS ARE A DEEPER TONE OF THAT SAME HUE and stay exactly where they
 * were: `--brand-ink` (the primary AFTER contrast.ts has fitted it as text)
 * pushed a quarter of the way to `--foreground`. Deepening them again would
 * only drag the hue toward neutral, and the arithmetic below says they do not
 * need it — a lighter plate under an unchanged ink is a contrast RISE, not a
 * fall. That mix darkens the ink on a light palette and LIGHTENS it on a dark
 * one, because `--foreground` flips with the palette, so one expression reads
 * in both without a branch.
 *
 * MEASURED at the new 12%, because "a brand colour" is not a promise on its own
 * (sRGB relative luminance, plate and ink both computed through the oklab mix):
 *   · Lucent's own default (#111E2C on #FFFFFF) draws a #DEE1E3 plate — one
 *     clear step up from the 18% pass's #CFD2D5 — under #141F2C initials:
 *     12.6:1, up from 10.9:1, AAA with room to spare;
 *   · the WORST office a client can pick is still a mid-light hue, where
 *     contrast.ts has had to darken brand-ink to the edge of its own 4.5:1 fit
 *     against the card while the plate sits near white. That pairing now lands
 *     at ~5.9:1, up from the 18% pass's ~5.0:1 and far clear of the retired
 *     30%/15% pair's ~3.7:1. Every hue an office can choose stays over AA, so
 *     the founder's lighter plate and the legibility gate wanted the same move
 *     for the third time running.
 *
 * RUNTIME TOKENS ONLY, per the white-label law: `--primary` resolves to
 * `--org-primary` by day and `--org-primary-dark` at night, both stamped from
 * Branding onto <html>, so changing the office's colour repaints every face on
 * the next paint in BOTH palettes with nothing here to edit. Never
 * `var(--color-*)`: those are compile-time aliases under `@theme inline` and
 * never reach the browser, so one inside an arbitrary value resolves to nothing
 * and the plate would render blank.
 */

/** The one fallback treatment. Every number in it is explained above: 12% of
 *  the brand into the light card, the dark palette's own 20% left exactly
 *  where the founder signed it off, and initials a quarter of the way from the
 *  fitted brand ink toward the palette's own. */
const AVATAR_PASTEL =
  "bg-[color-mix(in_oklab,var(--primary)_12%,var(--card))] dark:bg-[color-mix(in_oklab,var(--primary)_20%,var(--card))] text-[color-mix(in_oklab,var(--brand-ink)_75%,var(--foreground))]"

const SIZES = {
  /** Inline with a line of text: audit and uploader lines. text-2xs, the
   *  scale's floor: two initials measure 14.7px inside the 24px box, so the
   *  step up from the off-scale 10px costs nothing but legibility. */
  xs: { box: "size-6", text: "text-2xs", px: 24 },
  /** List rows: notifications, roster on a phone. */
  sm: { box: "size-8", text: "text-xs", px: 32 },
  /** The default: roster rows, the sidebar user block, the org tree. */
  md: { box: "size-10", text: "text-sm", px: 40 },
  /** A profile header. */
  lg: { box: "size-16", text: "text-xl", px: 64 },
  /** The profile page's own upload preview. */
  xl: { box: "size-24", text: "text-3xl", px: 96 },
} as const

export type AvatarSize = keyof typeof SIZES

export const Avatar = ({
  src,
  name,
  size = "md",
  alt = "",
  className,
  plateClassName,
}: {
  src?: string | null
  name?: string | null
  size?: AvatarSize
  /** Leave empty when the name is rendered beside it (the usual case). */
  alt?: string
  /** Dresses the FRAME: size, ring, position. Not the fallback fill. */
  className?: string
  /** The deliberate escape hatch from the one treatment. Nothing passes it
   *  today; it exists so that overriding the fallback has to be a decision
   *  somebody wrote down, rather than a side effect of `className`. */
  plateClassName?: string
}) => {
  const spec = SIZES[size]
  const initials = initialsOf(name)

  return (
    <span
      data-slot="avatar"
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-medium select-none",
        spec.box,
        spec.text,
        className
      )}
      /* The initials are decorative when a name is beside them; when the avatar
         stands alone the img below carries the accessible name instead. */
      aria-hidden={alt === "" ? true : undefined}
    >
      {/* Rendered even with no initials to show: this plate is the frame's FILL
          as well as the initials' ground, so a nameless person still gets the
          pastel rather than whatever the frame happens to be wearing. */}
      <span
        data-slot="avatar-fallback"
        className={cn(
          "absolute inset-0 flex items-center justify-center rounded-full",
          AVATAR_PASTEL,
          plateClassName
        )}
      >
        {initials}
      </span>
      {src && (
        <img
          src={src}
          alt={alt}
          width={spec.px}
          height={spec.px}
          loading="lazy"
          decoding="async"
          /* After the plate in the DOM, so the picture paints over it: the
             initials are what shows while this loads and if it never arrives. */
          className="absolute inset-0 size-full object-cover"
        />
      )}
    </span>
  )
}

/**
 * The avatar with the person's name (and optionally a second line) beside it —
 * the shape every list actually wants, so no list has to re-invent the gap and
 * the truncation rules.
 */
export const AvatarWithName = ({
  src,
  name,
  secondary,
  size = "md",
  className,
}: {
  src?: string | null
  name: string
  secondary?: React.ReactNode
  size?: AvatarSize
  className?: string
}) => (
  <span className={cn("flex min-w-0 items-center gap-2.5", className)}>
    <Avatar src={src} name={name} size={size} />
    <span className="flex min-w-0 flex-col">
      <span className="truncate text-sm font-medium">{name}</span>
      {secondary && (
        <span className="truncate text-xs text-muted-foreground">{secondary}</span>
      )}
    </span>
  </span>
)
