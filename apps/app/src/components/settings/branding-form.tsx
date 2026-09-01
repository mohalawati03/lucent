"use client"

import { useActionState, useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { saveBranding } from "@/app/(workspace)/(staff)/settings/actions"
import {
  morphTheme,
  snapshotThemeVars,
  type ThemeVars,
} from "@/components/onboarding/theme-morph"
import { useReducedMotion } from "@/components/onboarding/use-reduced-motion"
import { ColourPicker } from "@/components/settings/colour-picker"
import { LogoField, WideLogoField } from "@/components/settings/logo-field"
import { type BrandingState } from "@/components/settings/schema"
import { DEFAULT_CANVAS, DEFAULT_CANVAS_DARK } from "@/components/theme/contrast"
import { orgThemeVars } from "@/components/theme/org-theme"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { pairsFromColours, type ColourPair } from "@/lib/branding/extract-colours"

export type BrandingData = {
  logo_url: string | null
  /** The wide horizontal lockup (founder note 48): null when none is uploaded
   *  — or while 0039 is not deployed, which the form deliberately cannot tell
   *  apart. The control renders either way; saving is what is guarded. */
  logo_wide_url: string | null
  primary_color: string
  accent_color: string
  /** The chosen ground, already defaulted to the wool by the page when the
   *  office never chose one (or the column has not been deployed yet). */
  background_color: string
}

const initial: BrandingState = { ok: false }

/**
 * The dedicated Branding tab (§6): the office logo and the two brand colours,
 * split out of the organisation profile so an owner scanning settings finds
 * "Branding" by name. Saving re-themes the workspace immediately via the same
 * theme-morph the onboarding wizard uses; the server render that follows
 * paints identical colours because both sides run the same contrast solver.
 */
export const BrandingForm = ({ branding }: { branding: BrandingData }) => {
  const t = useTranslations("property.settings.org")
  const tBrand = useTranslations("property.settings.branding")
  const router = useRouter()
  const reduced = useReducedMotion()
  const [state, action, pending] = useActionState(saveBranding, initial)
  // The state object a toast was already shown for. The counter that stood
  // here BEFORE was incremented and never read (note 74a): the effect below
  // re-runs whenever router.refresh() re-renders this component and next-intl
  // hands `t` a fresh identity, `state.ok` is still true, and every re-run
  // fired another "Saved" — one click, a fan of toasts. Each successful submit
  // returns a DISTINCT object from the action, so identity is exactly
  // "one toast per save".
  const handled = useRef<BrandingState | null>(null)

  // Colour pairs sampled from the logo (the stored one, or a fresh upload the
  // moment it is chosen), offered ahead of the presets in the picker below.
  const [extracted, setExtracted] = useState<ColourPair[]>([])
  const onLogoColours = useCallback(
    (colours: string[]) => setExtracted(pairsFromColours(colours)),
    []
  )

  // The choices currently in the picker, so a successful save can re-theme
  // the workspace immediately rather than waiting for the next server render.
  const chosenPair = useRef<ColourPair>({
    primary: branding.primary_color,
    accent: branding.accent_color,
  })
  const chosenBackground = useRef(branding.background_color)

  useEffect(() => {
    if (!state.ok || handled.current === state) return
    handled.current = state
    toast.success(t("saved"))
    // Saving re-themes the workspace NOW: morph the --org-* vars to the saved
    // choices (the wizard's signature move, reduced-motion collapses it to an
    // instant apply). orgThemeVars is the exact function the root layout
    // stamps <html> with — the ground included, when one was chosen — so the
    // colours this settles on are the colours the next server render paints.
    const { primary, accent } = chosenPair.current
    // The canvas keys are seeded with the DEFAULTS first, so they are part of
    // the morph set even when the office just reset to the wool: orgThemeVars
    // omits them then (absence-is-default), but a PREVIOUS save may have
    // written custom values onto <html> outside React's knowledge, and a key
    // missing from this set would leave that stale ground standing.
    const to = {
      "--org-canvas": DEFAULT_CANVAS,
      "--org-canvas-dark": DEFAULT_CANVAS_DARK,
      ...(orgThemeVars(
        primary,
        accent,
        chosenBackground.current
      ) as unknown as ThemeVars),
    }
    morphTheme(snapshotThemeVars(Object.keys(to)), to, { reduced })
    // The theme re-injects on the next server render; refresh pulls it through
    // (the host→org cache may hold the old colours for up to a minute).
    router.refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, router, t])

  const formError = !state.ok ? state.formError : undefined
  const colourError =
    !state.ok && state.fieldErrors && Object.keys(state.fieldErrors).length > 0

  return (
    // gap-8 between groups and p-6 inside the cards ([--card-spacing] is the
    // Card's own knob): the overview's calm, note 29 — settings had drifted a
    // full step denser than the pages it configures.
    <form action={action} className="flex flex-col gap-8">
      {/* FLAT (founder note 40): a settings card is a borderless plane on the canvas — the shadow the ui Card ships is silenced in both palettes, nothing else about the dress changes. */}
      <Card className="[--card-spacing:--spacing(6)] shadow-none">
        <CardHeader>
          <CardTitle className="text-sm">{tBrand("title")}</CardTitle>
          <p className="text-xs text-muted-foreground">{tBrand("subtitle")}</p>
        </CardHeader>
        <CardContent className="flex flex-col gap-7">
          <LogoField currentLogoUrl={branding.logo_url} onColours={onLogoColours} />
          <WideLogoField currentLogoUrl={branding.logo_wide_url} />
          <ColourPicker
            initialPrimary={branding.primary_color}
            initialAccent={branding.accent_color}
            initialBackground={branding.background_color}
            extracted={extracted}
            onPairChange={(pair) => {
              chosenPair.current = pair
            }}
            onBackgroundChange={(background) => {
              chosenBackground.current = background
            }}
          />
        </CardContent>
      </Card>

      {/* The "What changes when you save" explainer card that stood here is
          GONE at the founder's word (note 75): the live preview above already
          shows what saving does, and a paragraph restating a picture was
          furniture. Its message keys stay in the files for history. */}
      {(formError || colourError) && (
        <p role="alert" className="text-sm text-destructive-ink">
          {formError ? t(`errors.${formError}`) : t("errors.server")}
        </p>
      )}

      <div className="flex items-center gap-2">
        {/* loading, not disabled: the Button keeps its label, adds a spinner,
            marks itself aria-busy and refuses a second click, so the round trip
            cannot be posted twice. */}
        <Button type="submit" loading={pending}>
          {pending ? t("saving") : t("save")}
        </Button>
      </div>
    </form>
  )
}
