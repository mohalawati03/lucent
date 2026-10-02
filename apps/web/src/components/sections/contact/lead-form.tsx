"use client"

import * as React from "react"
import { useActionState, useState } from "react"
import { AnimatePresence } from "motion/react"
import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { useLocale, useTranslations } from "next-intl"
import { toast } from "sonner"

import { LucentMarkHero } from "@/components/motion/lucent-mark-hero"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { company } from "@/content/company"
import { Link, usePathname } from "@/i18n/navigation"
import { submitLead } from "@/lib/actions/submit-lead"
import { leadSchema } from "@/lib/lead-schema"
import { EASE } from "@/lib/motion"
import { SYSTEM_INTEREST_KEYS, type SystemInterest } from "@/lib/products"
import { cn } from "@/lib/utils"

// Field spotlight: on focus the border lights ice and a soft glow blooms
// around the field. A traveling border sweep needs global CSS (off-limits
// here), so the accepted simplification is this static-but-glowing state;
// transition-[color,box-shadow] lets the bloom ease in and out.
const inputClass =
  "h-11 bg-background/60 transition-[color,box-shadow] focus-visible:border-ice focus-visible:ring-ice/25 focus-visible:shadow-[0_0_0_1px_var(--ice),0_0_18px_-4px_var(--glow-1)] dark:bg-input/20"

const labelClass = "transition-colors duration-200"

/* The select is A FIELD AMONG FIELDS — the founder's call. It used to wear
   the platform's pill skin (rounded-[11.25rem], borderless card, its own
   shadow), which put one rounded stranger in a column of rectangular
   inputs. The trigger now reuses inputClass itself, so surface, border and
   radius can never drift from the text fields again; only the height
   restatement is select-specific (the trigger's data-[size] variant
   outranks a bare h-11), plus a hover-tint mute — inputs do not tint on
   hover, so neither may this. */
const selectTrigger =
  "w-full px-2.5 text-base data-[size=default]:h-11 md:text-sm dark:hover:bg-input/20"
/* THE OPEN REVEAL CANNOT LIVE ON SelectPrimitive.Content. With
   position="popper", Radix writes an inline `animation: none` onto that
   exact element until floating-ui reports placement (@radix-ui/react-popper
   dist: `animation: !isPositioned ? "none" : …` on the same node that
   carries data-state and this className) — so a
   data-[state=open]:animate-in there is suppressed at the only moment a
   mount animation can start, and the menu popped in with no entrance. The
   CLOSE direction was never touched (by close time the panel is long
   positioned), which is exactly the "close works, open doesn't" the
   founder saw. So the Content is now a transparent, `group`-marked shell
   that keeps ONLY the close animation (where it demonstrably fires), and
   the dressed panel is the child below, out of Radix's reach. */
const controlPanel =
  /* fade-in-100/zoom-in-100: the base ui/select shell still carries its own
     data-open:animate-in — normally eaten by the popper suppression, but on
     a fast frame it could fire late and compound with the card's reveal.
     These zero out its enter DISTANCES (opacity 1, scale 100%) instead of
     fighting animate-in over the animation shorthand: the data-[state=…]
     attribute selector outweighs the base's :where()-wrapped custom
     variant, so the override is deterministic, and a no-op enter is
     invisible whether or not it runs. */
  "group bg-transparent shadow-none ring-0 data-[state=open]:fade-in-100 data-[state=open]:zoom-in-100 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 motion-reduce:animate-none"
/* The visible panel INSIDE the content shell — the quiet dress, and the
   site's fade+zoom OPEN on an element Radix never inline-styles. It mounts
   with the shell already stamped data-state="open", so the group variant
   matches from the first frame and `animation: enter` genuinely runs. The
   100ms delay with fill-mode both (set through tw-animate's --tw-animation
   vars — the animate-in shorthand reads them) holds the panel at the
   keyframes' `from` (invisible) across floating-ui's positioning pass, so
   the reveal cannot play itself out off-screen and arrive already
   finished. transform-origin follows the popper's own origin var
   (inherited from the shell), so the zoom grows out of the trigger
   whichever side the menu lands — no rtl special-casing needed. Close
   stays on the shell: its zoom/fade carries this whole subtree with it.

   AND IT WEARS THE FIELD'S SURFACE, not --popover (round 7, the founder:
   the open menu has to read as one clean piece with the input). --popover
   is Snow in daylight — literal white hanging off a field that composites
   to Frost — and #1e3252 at night, a lighter, bluer slab than the field's
   near-black; either way the menu announced itself as a second, unrelated
   object. --field-surface (globals.css) is the single token holding what a
   field on this site composites TO, opaque, so the panel and the input are
   now the same colour by construction rather than by coincidence, in both
   themes. The edge moves with it for the same reason: border-input is the
   field's own rule, so the two pieces meet at one weight instead of the
   field's #b9cbd8 against the panel's lighter --border. The panel cannot
   simply reuse the field's translucent classes — a floating menu the page
   shows through is a smear, not a surface — which is exactly why the token
   carries the composite and not the recipe. */
const controlPanelCard =
  "rounded-lg border border-input bg-(--field-surface) text-foreground shadow-md duration-100 origin-(--radix-select-content-transform-origin) [--tw-animation-delay:100ms] [--tw-animation-fill-mode:both] group-data-[state=open]:animate-in group-data-[state=open]:fade-in-0 group-data-[state=open]:zoom-in-95 motion-reduce:animate-none"

type ValidatedField = "name" | "organization" | "email" | "phone" | "message"

// The leads table accepts every historical system key (SYSTEM_INTEREST_KEYS
// stays frozen for the DB), but the site sells one product now — only these
// options are offered to visitors.
const VISIBLE_SYSTEM_OPTIONS = [
  "property",
  "other",
] as const satisfies readonly SystemInterest[]

const emptySubscribe = () => () => {}

export function LeadForm() {
  const t = useTranslations("contact.form")
  const success = useTranslations("contact.success")
  const cta = useTranslations("common.cta")
  const products = useTranslations("products")
  const locale = useLocale()
  const pathname = usePathname()
  const reduced = useReducedMotionSafe()

  const [state, formAction, pending] = useActionState(submitLead, {
    status: "idle" as const,
  })
  // "" = validated clean on blur; undefined = untouched
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({})
  const [chosenSystem, setChosenSystem] = useState<SystemInterest | null>(null)
  // Empty fields are never flagged before the visitor tries to send —
  // blur validation only wakes up after the first submit attempt.
  const [attempted, setAttempted] = useState(false)

  // URL state is read via useSyncExternalStore (server snapshot first, real
  // value after hydration) so the form itself stays in the prerendered HTML —
  // useSearchParams would swap the whole subtree for a Suspense fallback.
  const search = React.useSyncExternalStore(
    emptySubscribe,
    () => window.location.search,
    () => ""
  )
  const requested = new URLSearchParams(search).get("system")
  const urlSystem =
    requested && (SYSTEM_INTEREST_KEYS as readonly string[]).includes(requested)
      ? (requested as SystemInterest)
      : null
  // Old links may still request a retired vertical — the key remains valid,
  // but the visible choice folds into "other" (the original query string is
  // preserved in sourcePage for context).
  const visibleUrlSystem =
    urlSystem && !(VISIBLE_SYSTEM_OPTIONS as readonly string[]).includes(urlSystem)
      ? "other"
      : urlSystem
  const system = chosenSystem ?? visibleUrlSystem ?? "property"
  const sourcePage = `${pathname}${search}`

  const mountedAt = React.useRef<number>(0)
  const elapsedRef = React.useRef<HTMLInputElement>(null)
  const successHeadingRef = React.useRef<HTMLHeadingElement>(null)

  React.useEffect(() => {
    mountedAt.current = performance.now()
  }, [])

  // A fresh server result must not be masked by stale blur-time validation —
  // adjust during render (the sanctioned prev-state pattern), not in an effect.
  const [prevState, setPrevState] = useState(state)
  if (state !== prevState) {
    setPrevState(state)
    setClientErrors({})
  }

  React.useEffect(() => {
    if (state.status === "error" && state.error === "server") {
      toast.error(t("serverError", { email: company.email }))
    }
  }, [state, t])

  const handleBlur = (
    event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    if (!attempted) return
    const { name, value } = event.target
    if (!(name in leadSchema.shape)) return
    const result = leadSchema.shape[name as ValidatedField].safeParse(value)
    setClientErrors((prev) => ({
      ...prev,
      [name]: result.success ? "" : (result.error.issues[0]?.message ?? ""),
    }))
  }

  const handleSubmit = () => {
    setAttempted(true)
    // Elapsed time measured on ONE clock (this client) — the server only
    // reads the duration, never compares machine clocks.
    if (elapsedRef.current) {
      elapsedRef.current.value = String(
        Math.round(performance.now() - mountedAt.current)
      )
    }
  }

  const requiredMark = (
    <span aria-hidden="true" className="text-lumen">
      *
    </span>
  )

  const errorFor = (field: string): string | undefined => {
    const client = clientErrors[field]
    if (client !== undefined) return client ? t(`errors.${client}`) : undefined
    const server = state.status === "error" ? state.fields?.[field] : undefined
    return server ? t(`errors.${server}`) : undefined
  }

  const describedBy = (field: string, extra?: string): string | undefined => {
    const ids = [
      errorFor(field) ? `lead-${field}-error` : null,
      extra ?? null,
    ].filter(Boolean)
    return ids.length ? ids.join(" ") : undefined
  }

  const swap = {
    initial: reduced ? { opacity: 0 } : { opacity: 0, y: 8 },
    animate: reduced ? { opacity: 1 } : { opacity: 1, y: 0 },
    exit: reduced ? { opacity: 0 } : { opacity: 0, y: 8 },
    transition: { duration: 0.35, ease: EASE },
  }

  // One persistent AnimatePresence hosts both panels so the outgoing one can
  // finish its exit before the other enters. initial={false} keeps the
  // prerendered form static on first paint.
  return (
    <AnimatePresence mode="wait" initial={false}>
      {state.status === "success" ? (
        <Motion.div
          key="success"
          {...swap}
          // Focus can only land once the panel has mounted — with
          // mode="wait" that is after the form's exit completes.
          onAnimationComplete={() => successHeadingRef.current?.focus()}
          role="status"
          className="flex min-h-[32rem] flex-col items-center justify-center text-center"
        >
          <LucentMarkHero className="text-primary dark:text-ice size-16" />
          <h2 ref={successHeadingRef} tabIndex={-1} className="text-h2 mt-8 outline-none">
            {success("title")}
          </h2>
          <p className="text-muted-foreground mt-4 max-w-sm text-balance leading-relaxed">
            {success("body")}
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Button variant="outline" asChild>
              <Link href="/">{cta("returnHome")}</Link>
            </Button>
            <Button variant="ghost" asChild>
              <Link href="/features">{success("exploreProperty")}</Link>
            </Button>
          </div>
        </Motion.div>
      ) : (
        <Motion.form
          key="form"
          {...swap}
          action={formAction}
          onSubmit={handleSubmit}
          noValidate
        >
          <FieldGroup>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field data-invalid={!!errorFor("name") || undefined}>
                <FieldLabel htmlFor="lead-name" className={labelClass}>
                  {t("labels.name")} {requiredMark}
                </FieldLabel>
                <Input
                  id="lead-name"
                  name="name"
                  type="text"
                  required
                  autoComplete="name"
                  aria-invalid={!!errorFor("name") || undefined}
                  aria-describedby={describedBy("name")}
                  onBlur={handleBlur}
                  className={inputClass}
                />
                <FieldError id="lead-name-error">{errorFor("name")}</FieldError>
              </Field>
              <Field data-invalid={!!errorFor("organization") || undefined}>
                <FieldLabel htmlFor="lead-organization" className={labelClass}>
                  {t("labels.organization")} {requiredMark}
                </FieldLabel>
                <Input
                  id="lead-organization"
                  name="organization"
                  type="text"
                  required
                  autoComplete="organization"
                  aria-invalid={!!errorFor("organization") || undefined}
                  aria-describedby={describedBy("organization")}
                  onBlur={handleBlur}
                  className={inputClass}
                />
                <FieldError id="lead-organization-error">
                  {errorFor("organization")}
                </FieldError>
              </Field>
            </div>

            <Field data-invalid={!!errorFor("system") || undefined}>
              <FieldLabel htmlFor="lead-system" className={labelClass}>
                {t("labels.system")} {requiredMark}
              </FieldLabel>
              <Select
                name="system"
                required
                value={system}
                onValueChange={(value) =>
                  setChosenSystem(value as SystemInterest)
                }
              >
                <SelectTrigger
                  id="lead-system"
                  aria-invalid={!!errorFor("system") || undefined}
                  aria-describedby={describedBy("system")}
                  /* inputClass FIRST: this trigger is dressed as a text
                     field, identically — same bg, border, radius, and the
                     same focus spotlight */
                  className={cn(inputClass, selectTrigger)}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" className={controlPanel}>
                  {/* the animated panel — see controlPanelCard for why the
                      open reveal lives here and not on the Content */}
                  <div className={controlPanelCard}>
                    {VISIBLE_SYSTEM_OPTIONS.map((key) => (
                      <SelectItem key={key} value={key}>
                        {key === "other" ? t("systemOther") : products(`${key}.name`)}
                      </SelectItem>
                    ))}
                  </div>
                </SelectContent>
              </Select>
              <FieldError id="lead-system-error">{errorFor("system")}</FieldError>
            </Field>

            <div className="grid gap-5 sm:grid-cols-2">
              <Field data-invalid={!!errorFor("email") || undefined}>
                <FieldLabel htmlFor="lead-email" className={labelClass}>
                  {t("labels.email")} {requiredMark}
                </FieldLabel>
                <Input
                  id="lead-email"
                  name="email"
                  type="email"
                  dir="ltr"
                  required
                  autoComplete="email"
                  aria-invalid={!!errorFor("email") || undefined}
                  aria-describedby={describedBy("email")}
                  onBlur={handleBlur}
                  className={inputClass}
                />
                <FieldError id="lead-email-error">{errorFor("email")}</FieldError>
              </Field>
              <Field data-invalid={!!errorFor("phone") || undefined}>
                <FieldLabel htmlFor="lead-phone" className={labelClass}>
                  {t("labels.phone")} {requiredMark}
                </FieldLabel>
                <Input
                  id="lead-phone"
                  name="phone"
                  type="tel"
                  dir="ltr"
                  required
                  autoComplete="tel"
                  aria-invalid={!!errorFor("phone") || undefined}
                  aria-describedby={describedBy("phone", "lead-phone-hint")}
                  onBlur={handleBlur}
                  className={inputClass}
                />
                <FieldDescription id="lead-phone-hint">{t("phoneHint")}</FieldDescription>
                <FieldError id="lead-phone-error">{errorFor("phone")}</FieldError>
              </Field>
            </div>

            <Field data-invalid={!!errorFor("message") || undefined}>
              <FieldLabel htmlFor="lead-message" className={labelClass}>
                {t("labels.message")}
                <span className="text-muted-foreground text-xs font-normal">
                  {t("optional")}
                </span>
              </FieldLabel>
              <Textarea
                id="lead-message"
                name="message"
                rows={4}
                maxLength={1000}
                aria-invalid={!!errorFor("message") || undefined}
                aria-describedby={describedBy("message")}
                onBlur={handleBlur}
                className="min-h-28 bg-background/60 transition-[color,box-shadow] focus-visible:border-ice focus-visible:ring-ice/25 focus-visible:shadow-[0_0_0_1px_var(--ice),0_0_18px_-4px_var(--glow-1)] dark:bg-input/20"
              />
              <FieldError id="lead-message-error">{errorFor("message")}</FieldError>
            </Field>

            <div className="sr-only" aria-hidden="true">
              <input name="website" type="text" tabIndex={-1} autoComplete="off" />
            </div>
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="sourcePage" value={sourcePage} />
            <input ref={elapsedRef} type="hidden" name="elapsedMs" defaultValue="" />

            <Button
              type="submit"
              variant="luminous"
              size="xl"
              className="w-full"
              disabled={pending}
            >
              {pending ? t("submitting") : t("submit")}
            </Button>
          </FieldGroup>
        </Motion.form>
      )}
    </AnimatePresence>
  )
}
