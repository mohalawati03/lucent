"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * THE EXPANDING FILL — the founder's fourth and final description, and this
 * time it is the THEME TOGGLE's grammar exactly: the navy does not travel,
 * it GROWS. Click, and the dark floods outward until the whole page is navy;
 * under that cover the faces trade places; then the flood recedes onto the
 * other side. Nothing slides. Nothing is ever half-covered.
 *
 * THE SHAPE. At rest the navy is not a panel with a rounded edge — it is the
 * visible edge of a GIANT CIRCLE, 190svh across, standing mostly off-canvas.
 * Its arc crosses the card as one gentle, enormous curve, which is what "not
 * a half circle — a huge smooth circle" asks for. The flood is that same
 * circle scaling up about its own centre.
 *
 * THE MECHANICS. One element, one transitioned property, no layout:
 *   - transform: scale(1 → 3.1) drives the flood and the recede — it
 *     composites, so the flood runs at full frame rate.
 *   - the circle's PLACE (which side it stands on) changes with NO
 *     transition, exactly once, while the screen is fully navy — an instant
 *     jump nobody can see.
 * The branded content lives on its OWN layer, centred in the navy's half —
 * never inside the scaling circle (it would scale with it) and never pinned
 * to a corner the arc could clip, which is also what fixes the founder's
 * "top text isn't showing". It fades out before the flood and returns after
 * the recede. Logical insets throughout, so Arabic floods the other way.
 *
 * THE PACE (founder, notes 78 and 80): 300ms a leg now — the founder asked for
 * one more step of speed after the 450→360 trim, so every number in the
 * sequence scaled by the same five sixths: the fill, the recede, and the three
 * fade timings below. The relative rhythm — out before cover, form first,
 * words a beat later — is untouched.
 */
const FILL_MS = 300

/* ── THE NAVY IS PINNED, NOT THEMED (founder, note 34) ─────────────────────
   The circle wears bg-rail, and the light rail was re-pointed to WHITE for
   the workspace (notes 12/14) — which quietly bleached this blob by day. The
   founder wants the auth page's field deep navy in BOTH palettes, so the blob
   and everything riding it resolve the rail ladder to the DARK derivation the
   night rail already uses: --org-rail-dark and its companions, which the root
   layout stamps inline on <html> for every request in both palettes
   (org-theme.ts), so they are always present and always the deep field — the
   brand navy for the default identity, a client's own deep hue for a branded
   office, exactly as the night rail behaves. Re-scoping the custom properties
   here, rather than swapping utility classes, also re-skins the field and
   fieldFoot content the shell renders INTO this layer (its logo plate is
   bg-rail-active, its lines text-rail-muted-foreground), because every rail-*
   utility inside resolves these same inherited variables (@theme inline). In
   dark mode the override is a no-op: it names the very values the palette
   already picked. Cast because CSSProperties does not admit custom property
   names — the same cast org-theme.ts makes for the same reason. */
const NAVY_LADDER = {
  "--rail": "var(--org-rail-dark)",
  "--rail-foreground": "var(--org-rail-ink-dark)",
  "--rail-muted-foreground": "var(--org-rail-muted-dark)",
  "--rail-accent": "var(--org-rail-hover-dark)",
  "--rail-border": "var(--org-rail-border-dark)",
  "--rail-active": "var(--org-rail-ink-dark)",
  "--rail-active-foreground": "var(--org-rail-active-ink-dark)",
} as React.CSSProperties

type Phase = "rest" | "filling" | "receding"

export const AuthSwitch = ({
  field,
  fieldFoot,
  signIn,
  signUp,
  labels,
  initialSignUp = false,
  paths,
}: {
  field: React.ReactNode
  fieldFoot: React.ReactNode
  signIn: React.ReactNode
  signUp: React.ReactNode
  /** Open on the second face (the partner portal's /signup route). */
  initialSignUp?: boolean
  /** When each face has its own address, the bar follows the switch. */
  paths?: { signIn: string; signUp: string }
  labels: {
    toSignUpTitle: string
    toSignUpBody: string
    toSignUpCta: string
    toSignInTitle: string
    toSignInBody: string
    toSignInCta: string
  }
}) => {
  const [signup, setSignup] = React.useState(initialSignUp)
  const [phase, setPhase] = React.useState<Phase>("rest")
  const timers = React.useRef<number[]>([])

  const toggle = () => {
    if (phase !== "rest") return
    if (paths) window.history.replaceState(null, "", signup ? paths.signIn : paths.signUp)
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    if (reduced) {
      setSignup((v) => !v)
      return
    }
    setPhase("filling")
    timers.current.push(
      window.setTimeout(() => {
        /* the screen is all navy right now: swap sides invisibly */
        setSignup((v) => !v)
        setPhase("receding")
        timers.current.push(window.setTimeout(() => setPhase("rest"), FILL_MS))
      }, FILL_MS)
    )
  }

  React.useEffect(() => () => timers.current.forEach(window.clearTimeout), [])

  /* ── the giant circle ─────────────────────────────────────────────────
     Diameter 190svh: tall enough that the chord a viewport cuts from it is
     one gentle arc, not a bulge. At rest its crown reaches --crown of the
     width from its own side. Filling, it scales 3.1 about its centre — the
     smaller circle travels less, so the flood finishes sooner at the same
     speed, and the higher scale keeps the farthest corner swallowed at any
     aspect ratio.

     THE CROWN IS TWO-STEP (founder's tablet bug): at 58% the arc grazed the
     card between lg and xl. The card is max-w-100 (400px) centred in its
     half behind sm:px-8, so its near edge sits at 0.75W − 200px from the
     navy side — 55.5% at W=1024, 57.6% at W=1152, 59.4% at W=1280 — while a
     58% crown reached 594/668/742px: overlapping by 26px at 1024 and 4px at
     1152, clear by 18px only from 1280 up. So below xl the crown reaches
     52% instead (Tailwind sets --crown; the inline calc reads it):
       W=1024: crown 532px vs card edge 568px → 36px clear (was 26px over)
       W=1152: crown 599px vs card edge 664px → 65px clear (was  4px over)
       W=1280 (xl, 58% again): crown 742px vs card edge 760px → 18px clear
     The signup rest position mirrors it exactly — the circle stands off the
     other side with its crown at calc(100% − --crown), i.e. 48% below xl
     and 42% at xl+, and the signup card's near edge is 0.25W + 200px, the
     same numbers reflected. All logical (insetInlineStart), so RTL mirrors
     for free; the breakpoint swap changes only the untransitioned inset,
     never the transform the flood rides on. */
  const D = "190svh"
  const covering = phase !== "rest"
  const circleStyle: React.CSSProperties = {
    width: D,
    height: D,
    top: "50%",
    insetInlineStart: signup ? "calc(100% - var(--crown))" : `calc(var(--crown) - ${D})`,
    transform: `translateY(-50%) scale(${covering ? 3.1 : 1})`,
    transitionProperty: "transform",
    transitionDuration: `${FILL_MS}ms`,
    transitionTimingFunction:
      phase === "filling"
        ? "cubic-bezier(0.55, 0, 0.85, 0.6)"
        : "cubic-bezier(0.15, 0.4, 0.45, 1)",
  }

  /* content and forms: out quickly as the flood starts, back after it recedes.
     Every figure here rides FILL_MS's own 5/6 scale (note 80), so the fades
     keep their place in the choreography at the faster pace. */
  const OUT = "opacity-0 duration-[130ms] ease-in"
  /* the arriving side starts fading in DURING the recede — the reader sees
     the new face forming as the navy pulls away, not after (founder). The two
     delays stagger that arrival: the form waits a beat for the navy to clear
     its half, and the navy-side words wait a beat longer still, so both sides
     land together instead of the invitation appearing the instant the click
     registers (founder's note). */
  const IN_FORM = "opacity-100 delay-[65ms] duration-[265ms] ease-out"
  const IN_BRAND = "opacity-100 delay-[150ms] duration-[265ms] ease-out"

  const invite = (title: string, body: string, cta: string, active: boolean) => (
    <div
      aria-hidden={!active || undefined}
      className={cn(
        "col-start-1 row-start-1 flex flex-col items-center gap-5 text-center transition-opacity motion-reduce:transition-none",
        active && phase !== "filling" ? IN_BRAND : cn(OUT, "pointer-events-none")
      )}
    >
      <div>
        <p className="heading text-xl">{title}</p>
        <p className="mx-auto mt-1.5 max-w-xs text-sm text-rail-muted-foreground">{body}</p>
      </div>
      <button
        type="button"
        tabIndex={active && phase !== "filling" ? 0 : -1}
        onClick={toggle}
        className="w-fit rounded-full border-2 border-rail-foreground/70 px-8 py-3 text-sm font-semibold transition-colors duration-200 hover:bg-rail-accent focus-visible:ring-2 focus-visible:ring-rail-foreground focus-visible:outline-none motion-reduce:transition-none"
      >
        {cta}
      </button>
    </div>
  )

  return (
    <>
      {/* ── lg+: the flood ─────────────────────────────────────────────── */}
      <div className="relative hidden min-w-0 flex-1 overflow-hidden lg:flex">
        {/* the two forms, each on its half */}
        <div
          inert={!signup ? true : undefined}
          aria-hidden={!signup ? true : undefined}
          className={cn(
            "relative flex w-1/2 min-w-0 flex-col overflow-y-auto transition-opacity motion-reduce:transition-none",
            signup && phase !== "filling" ? IN_FORM : cn(OUT, "pointer-events-none")
          )}
        >
          {signUp}
        </div>
        <div
          inert={signup ? true : undefined}
          aria-hidden={signup ? true : undefined}
          className={cn(
            "relative flex w-1/2 min-w-0 flex-col overflow-y-auto transition-opacity motion-reduce:transition-none",
            !signup && phase !== "filling" ? IN_FORM : cn(OUT, "pointer-events-none")
          )}
        >
          {signIn}
        </div>

        {/* THE CIRCLE — the navy itself. Pure ground; content rides above.
            The ladder rides on it AND on the branded layer below: they are
            siblings, so neither inherits the other's variables. */}
        <div
          aria-hidden="true"
          style={{ ...circleStyle, ...NAVY_LADDER }}
          className="bg-rail absolute z-10 rounded-full [--crown:52%] motion-reduce:transition-none xl:[--crown:58%]"
        />

        {/* the branded layer, centred in the navy's half — clear of the arc */}
        <div
          className={cn(
            "absolute inset-y-0 z-20 flex w-[44%] flex-col items-center justify-center gap-16 px-10 text-rail-foreground",
            "transition-opacity motion-reduce:transition-none",
            phase !== "filling" ? IN_BRAND : cn(OUT, "pointer-events-none")
          )}
          style={{ insetInlineStart: signup ? "56%" : "0%", ...NAVY_LADDER }}
        >
          <div className="flex flex-col items-center text-center">{field}</div>
          {/* both invitations share one grid cell; the resting face's is live,
              the other faded out, inert to the pointer and untabbable — so the
              crossfade swaps words without the column ever changing height */}
          <div className="grid">
            {invite(labels.toSignUpTitle, labels.toSignUpBody, labels.toSignUpCta, !signup)}
            {invite(labels.toSignInTitle, labels.toSignInBody, labels.toSignInCta, signup)}
          </div>
          {fieldFoot}
        </div>
      </div>

      {/* ── below lg: the same two faces, crossfading ───────────────────── */}
      <div className="flex min-w-0 flex-1 flex-col lg:hidden">
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-7 py-8">
          {/* the resting face alone sets the height; the other lies over it,
              out of flow — the partner portal's sign-up face is several
              times taller than its sign-in face, and must not push it down */}
          <div className="relative grid min-w-0">
            <div
              inert={signup ? true : undefined}
              className={cn(
                "col-start-1 row-start-1 flex min-w-0 flex-col transition-opacity duration-300 motion-reduce:transition-none",
                signup ? "pointer-events-none invisible absolute inset-x-0 top-0 opacity-0" : "opacity-100"
              )}
            >
              {signIn}
            </div>
            <div
              inert={!signup ? true : undefined}
              className={cn(
                "col-start-1 row-start-1 flex min-w-0 flex-col transition-opacity duration-300 motion-reduce:transition-none",
                signup ? "opacity-100" : "pointer-events-none invisible absolute inset-x-0 top-0 opacity-0"
              )}
            >
              {signUp}
            </div>
          </div>
          {/* UNDER THE CARD, not pinned to the floor (founder): on a phone the
              invitation is the card's own next step, so it reads centred
              directly beneath it. No border-t — the gap does the separating,
              and nothing is anchored to a corner the thumb has to hunt for. */}
          <div className="flex flex-col items-center gap-1.5 px-5 text-center sm:px-8">
            <p className="text-muted-foreground text-sm">
              {signup ? labels.toSignInTitle : labels.toSignUpTitle}
            </p>
            <button
              type="button"
              onClick={toggle}
              className="text-brand-ink text-sm font-medium underline-offset-4 hover:underline"
            >
              {signup ? labels.toSignInCta : labels.toSignUpCta}
            </button>
          </div>
        </div>
        {/* POWERED BY LUCENT — bottom centre of the PAGE on phones (founder).
            The ground here is plain canvas, so a quiet centred line is enough:
            no glass pill. It sits outside the crossfade, so it serves both
            faces — the shell no longer prints its own copy inside the sign-in
            face, which sat mid-stack and vanished on the workspace face. */}
        <div className="flex shrink-0 justify-center pb-4">{fieldFoot}</div>
      </div>
    </>
  )
}
