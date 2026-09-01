"use client"

import * as React from "react"
import { usePathname } from "next/navigation"
import { CheckIcon, ChevronDownIcon, LanguagesIcon, Loader2Icon } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { DropdownMenu } from "radix-ui"

import { setLanguagePreference } from "@/components/preferences/actions"
import { Button } from "@/components/ui/button"
import { CONTROL_PANEL } from "@/components/ui/control"
import { Tooltip } from "@/components/ui/tooltip"
import { HEADER_CIRCLE, HEADER_GLYPH } from "@/components/workspace/rail-metrics"
import { cn } from "@/lib/utils"

/**
 * ONE LANGUAGE CONTROL, two skins.
 *
 * `LanguageSwitcher` is the original: a ghost button with the Languages glyph
 * and the current language's endonym, for the auth screens and the portal
 * header. `HeaderLanguage` is the workspace-header skin the founder asked for
 * (note 69: "language moves out of menus") — a compact icon circle beside the
 * theme toggle, dressed exactly as its sibling circles. Both open the SAME
 * end-aligned dropdown and both dispatch the SAME server action, so there is
 * one write path however the choice is made. Endonyms are never translated —
 * a reader looking for Arabic is looking for the word العربية, not for
 * whatever the interface currently calls it.
 *
 * The write path is the existing setLanguagePreference action: users.language
 * for a signed-in staff user (the preference follows the person, §5), the
 * cookie for portals and the login page, then a full redirect re-render —
 * which is correct for language, since every string on the page changes and
 * the document's dir may flip. Because the settings page's preference control
 * submits the same action against the same row, the two can never disagree.
 */

const LOCALES = [
  { code: "en", label: "English" },
  { code: "ar", label: "العربية" },
] as const

/** The choose-a-language act, shared by both skins: same guard, same action,
 *  same return-path plumbing, so a second skin cannot fork the write path. */
const useLanguageChoice = () => {
  const locale = useLocale()
  const pathname = usePathname()
  const [pending, startTransition] = React.useTransition()

  /* THE VISIBLE SWITCHING STATE (founder note 45): while the round trip runs,
     the PAGE CONTENT dips to 60% opacity — the whole document is about to be
     re-worded and possibly re-directed, and a page that sits at full strength
     while that happens looks like a control that did nothing. The dip is an
     inline style on the workspace's own <main id="main"> (the staff and
     portal shells both stamp that id; the auth screens' bare <main> is the
     fallback), written and removed HERE so the pending flag and the dim can
     never disagree: `pending` stays true through the transition until the new
     locale's render has landed, and the effect's cleanup restores the element
     the moment it flips back — or if the switcher unmounts mid-flight.
     motion-reduce (the founder's own carve-out): the spinner alone signals,
     the content does not dim — an opacity fade is exactly the kind of
     ambient movement that preference asks us not to make.
     The dim is OPACITY ONLY, deliberately no overlay colour (checked for
     founder note 44): the content simply recedes toward whichever canvas the
     theme already paints, so the tone is theme-correct by construction and
     there is no plate that could read brown at night. */
  React.useEffect(() => {
    if (!pending) return
    const content =
      document.getElementById("main") ?? document.querySelector("main")
    if (!content) return
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    if (reduced) return
    const style = (content as HTMLElement).style
    const prevOpacity = style.opacity
    const prevTransition = style.transition
    // 200ms: the workspace's calm band — the dip breathes in, nothing travels.
    style.transition = "opacity 200ms ease"
    style.opacity = "0.6"
    return () => {
      style.opacity = prevOpacity
      style.transition = prevTransition
    }
  }, [pending])

  const choose = (code: string) => {
    if (code === locale || pending) return
    const formData = new FormData()
    formData.set("language", code)
    // The action sends the browser back to the page it was on, query included;
    // safeReturnPath on the server is the gate that keeps this same-origin.
    formData.set("path", `${pathname}${window.location.search}`)
    startTransition(() => {
      void setLanguagePreference(formData)
    })
  }

  return { locale, pending, choose }
}

/** The options themselves — one radio list, rendered identically inside
 *  whichever trigger opened it. */
const LanguageOptions = ({
  locale,
  onChoose,
}: {
  locale: string
  onChoose: (code: string) => void
}) => (
  <DropdownMenu.RadioGroup value={locale} onValueChange={onChoose}>
    {LOCALES.map(({ code, label }) => (
      <DropdownMenu.RadioItem
        key={code}
        value={code}
        lang={code}
        className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-2 py-1.5 text-sm outline-none pointer-coarse:min-h-11 data-[highlighted]:bg-brand-wash data-[highlighted]:text-brand-ink"
      >
        {label}
        <DropdownMenu.ItemIndicator>
          <CheckIcon className="size-3.5" aria-hidden />
        </DropdownMenu.ItemIndicator>
      </DropdownMenu.RadioItem>
    ))}
  </DropdownMenu.RadioGroup>
)

export function LanguageSwitcher() {
  const t = useTranslations("preferences")
  const { locale, pending, choose } = useLanguageChoice()

  const current = LOCALES.find((entry) => entry.code === locale) ?? LOCALES[0]

  return (
    // Non-modal (note 55): the modal default's dismiss layer eats the first
    // outside click, so it closed the menu but never reached its target.
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={t("language")}
          aria-busy={pending || undefined}
          disabled={pending}
          /* Phase 6: rest is quiet, hover and open are the CLIENT's colour —
             the ghost variant now washes brand on hover, so the ink has to be
             the ink that wash was measured against (contrast.ts fits the pair),
             not --foreground sitting on someone else's tint. */
          className="gap-1.5 font-normal text-muted-foreground hover:text-brand-ink data-[state=open]:bg-brand-wash data-[state=open]:text-brand-ink"
        >
          {/* THE SPINNER (note 45): while the new locale renders, the glyph
              itself turns over — the one signal that survives motion-reduce,
              where the page dip stands down. A live region beside it says the
              same thing in words to a screen reader.
              text-muted-foreground EXPLICITLY (founder note 44): inherited
              ink under the disabled dimming composited to a warm brown on the
              night palette; the measured neutral rung is theme-correct in
              both modes and cannot drift with the trigger's hover states. */}
          {pending ? (
            <Loader2Icon
              className="size-4 animate-spin text-muted-foreground"
              aria-hidden
            />
          ) : (
            <LanguagesIcon className="size-4" aria-hidden />
          )}
          {pending && (
            <span role="status" className="sr-only">
              {t("switching")}
            </span>
          )}
          {/* The endonym is a luxury a 390px header cannot afford beside the
              hamburger, org name and search; the glyph plus the dropdown's
              endonyms stay. From sm up, unchanged. */}
          <span lang={current.code} className="hidden sm:inline">
            {current.label}
          </span>
          {/* The caret turns over while the menu is open — the same grammar as
              the quick-add "+" and the select popover, so every disclosure in
              the app reads the same way. `group/button` is on Button itself. */}
          <ChevronDownIcon
            className="size-3 opacity-60 transition-transform duration-200 group-data-[state=open]/button:rotate-180 motion-reduce:transition-none"
            aria-hidden
          />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          className={cn(CONTROL_PANEL, "z-50 min-w-36 p-1")}
        >
          <LanguageOptions locale={locale} onChoose={choose} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

/**
 * THE WORKSPACE HEADER'S LANGUAGE CIRCLE (founder, note 69): language leaves
 * the menus and stands in the header at the inline-start of the theme toggle,
 * a glyph-only circle in the header chips' own dress — bg-card at rest, the
 * brand wash under the pointer, the brand fill while its panel is open, the
 * same grammar the create circle speaks. The glyph alone cannot say
 * "language", so the Tooltip repeats the label the settings page uses, on
 * focus as well as hover.
 *
 * The panel is the SAME end-aligned CONTROL_PANEL dropdown as the ghost skin
 * above, and choosing dispatches the SAME setLanguagePreference action the
 * settings page submits — users.language plus the cookie — so the header, the
 * user menu and the settings page can never hold different answers.
 */
export function HeaderLanguage() {
  const t = useTranslations("preferences")
  const { locale, pending, choose } = useLanguageChoice()
  const label = t("language")

  return (
    // Non-modal (note 55): the modal default's dismiss layer eats the first
    // outside click, so it closed the menu but never reached its target.
    <DropdownMenu.Root modal={false}>
      <Tooltip content={label} side="bottom">
        <DropdownMenu.Trigger
          aria-label={label}
          aria-busy={pending || undefined}
          disabled={pending}
          className={cn(
            HEADER_CIRCLE,
            "flex cursor-pointer items-center justify-center rounded-full bg-card text-foreground",
            "transition-colors duration-150 motion-reduce:transition-none",
            "hover:bg-brand-wash hover:text-brand-ink",
            /* Open, it takes the brand fill its sibling circles wear when
               acted upon, so the header's open states stay one state. */
            "data-[state=open]:bg-primary data-[state=open]:text-primary-foreground",
            "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            "disabled:opacity-60",
          )}
        >
          {/* THE SPINNER (note 45): the circle's glyph turns over while the
              new locale renders — visible feedback in the control itself, and
              the one signal that survives motion-reduce (the page dip stands
              down there). The live region says it in words.
              text-muted-foreground (founder note 44): the circle's inherited
              text-foreground is the WARM porcelain at night, and at the
              disabled 60% it composited to a brown mark on the dark card —
              the measured neutral rung reads correctly in both palettes. */}
          {pending ? (
            <Loader2Icon
              className={cn(HEADER_GLYPH, "animate-spin text-muted-foreground")}
              aria-hidden
            />
          ) : (
            <LanguagesIcon className={HEADER_GLYPH} aria-hidden />
          )}
          {pending && (
            <span role="status" className="sr-only">
              {t("switching")}
            </span>
          )}
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          className={cn(CONTROL_PANEL, "z-50 min-w-36 p-1")}
        >
          <LanguageOptions locale={locale} onChoose={choose} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
