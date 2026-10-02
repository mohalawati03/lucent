"use client"

import * as React from "react"
import { usePathname, useRouter } from "next/navigation"
import { LifeBuoyIcon, LogOutIcon, UserRoundIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { signOut } from "@/app/(auth)/actions"
import { persistTheme, setLanguagePreference } from "@/components/preferences/actions"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown"
import { Tooltip } from "@/components/ui/tooltip"
import type { Locale } from "@/i18n/config"
import type { ThemeChoice } from "@/lib/preferences"
import { cn } from "@/lib/utils"

import {
  RAIL_BUTTON_SKIN,
  RAIL_FOOT_BUTTON,
  RAIL_FOOT_GLYPH_BOX,
  RAIL_FOOT_LABEL,
  RAIL_FOOT_LABEL_TEXT,
} from "./rail-metrics"

/**
 * THE PERSON, last in the rail's foot cluster — a 48px circle carrying their
 * face, exactly where the Figma puts it, opening the four things a person wants
 * from themselves: who am I signed in as, my profile, the two preferences that
 * are mine rather than the office's, and the door.
 *
 * ── why language and appearance moved in here ───────────────────────────────
 *
 * The Figma's header is a greeting, a search pill and two circles. There is no
 * room in it for a language switcher and a theme toggle, and the brief's
 * instruction for exactly that case is to fold them into the user menu and say
 * where they went. They are RADIO GROUPS rather than the old pair of header
 * controls, which is a small gain as well as a move: appearance regains its
 * third choice, "System", which the header's binary toggle could not express,
 * and both groups are real menu items, so arrow keys, type-ahead and Escape
 * work on them the way they work on everything else in the menu.
 *
 * Both writes are the EXISTING preference actions, unchanged:
 * `setLanguagePreference` (users.language + cookie, then a redirect back to
 * this page, because every string and the document's dir are about to change)
 * and `persistTheme` (users.theme + cookie, no redirect — the palette is CSS
 * and the attribute below flips it in the same frame as the click).
 *
 * Signing out stays a FORM POST to the server action, not a fetch: the session
 * is cleared by the server, and the form lives outside the menu's portal so the
 * submission cannot be interrupted by the menu closing over it. The rail keeps
 * its own visible sign-out button beside this one, which is what a person with
 * JavaScript disabled reaches.
 */

const LOCALES: { code: Locale; label: string }[] = [
  // Endonyms are never translated — a reader looking for Arabic is looking for
  // the word العربية, not for whatever the interface currently calls it.
  { code: "en", label: "English" },
  { code: "ar", label: "العربية" },
]

const THEMES: { value: ThemeChoice; key: string }[] = [
  { value: "system", key: "themeSystem" },
  { value: "light", key: "themeLight" },
  { value: "dark", key: "themeDark" },
]

export const UserMenu = ({
  name,
  role,
  locale,
  theme,
  avatar,
  tooltipSide = "right",
  profileHref = "/profile",
  signOutAction = signOut,
  support = false,
}: {
  name: string | null
  /** Already translated: the rail and this menu must not disagree. */
  role: string
  locale: Locale
  /** What the server resolved, so the pressed radio is right in the first byte. */
  theme: ThemeChoice
  /** The <Avatar>, rendered by the server. */
  avatar: React.ReactNode
  /** Physical, because Radix's `side` is: the rail mirrors, so this does too. */
  tooltipSide?: "left" | "right"
  /**
   * Where "my profile" goes — or `null` for a shell that has no such page.
   * The portals are exactly that case: a tenant and a landlord have no
   * public.users row, so there is no profile surface to send them to, and a
   * menu item leading nowhere is worse than a menu item that is not there.
   */
  profileHref?: string | null
  /**
   * The server action behind "Sign out". The workspace's own by default; the
   * partner portal brings its own, which ends only this browser's session and
   * lands on the partner sign-in rather than an office's.
   */
  signOutAction?: () => Promise<void>
  /**
   * Lucent's own support line (WhatsApp) — for the office's STAFF only, who
   * are Lucent's clients. Never in a portal: tenants and owners see the
   * office, not Lucent (white-label).
   */
  support?: boolean
}) => {
  const t = useTranslations("chrome")
  const tProfile = useTranslations("property.profile")
  const tPrefs = useTranslations("preferences")
  const router = useRouter()
  const pathname = usePathname()
  const formRef = React.useRef<HTMLFormElement>(null)
  const [themeChoice, setThemeChoice] = React.useState<ThemeChoice>(theme)
  const [, startTransition] = React.useTransition()

  const label = name ?? t("userMenu")

  const chooseLanguage = (code: string) => {
    if (code === locale) return
    const formData = new FormData()
    formData.set("language", code)
    // The action sends the browser back to the page it was on, query included;
    // safeReturnPath on the server is the gate that keeps this same-origin.
    formData.set("path", `${pathname}${window.location.search}`)
    startTransition(() => {
      void setLanguagePreference(formData)
    })
  }

  const chooseTheme = (value: string) => {
    const next = value as ThemeChoice
    setThemeChoice(next)
    // Optimistic and instant: the whole palette is CSS hanging off this one
    // attribute, so the page is already correct before the write lands. A
    // "system" choice stamps nothing and lets prefers-color-scheme decide,
    // which is exactly what the root layout does on the server.
    const root = document.documentElement
    if (next === "system") root.removeAttribute("data-theme")
    else root.setAttribute("data-theme", next)
    startTransition(async () => {
      await persistTheme(next)
      // Catches up anything the SERVER rendered from the resolved theme (the
      // Toaster's palette prop, the auth screens' pressed states).
      router.refresh()
    })
  }

  return (
    <>
      <DropdownMenu>
        <Tooltip content={label} side={tooltipSide}>
          <DropdownMenuTrigger
            aria-label={t("userMenu")}
            className={cn(
              RAIL_BUTTON_SKIN,
              RAIL_FOOT_BUTTON,
              /* THE CROP MOVED DOWN ONE BOX (founder, note 15). The button
                 used to carry `overflow-hidden` so the 64px Avatar read as
                 the collapsed 44px circle — and that same clip was what
                 amputated the name the instant the rail started closing, so
                 the one foot row with a person's name on it could never
                 animate out. The crop is the FACE's business, not the row's:
                 it lives on the glyph box below, which is exactly the circle
                 being cropped to, and the row is free to let its label ride
                 out over the canvas like the two rows above it. */
              "p-0",
              "group-data-[expanded]/rail:w-full group-data-[expanded]/rail:justify-start group-data-[expanded]/rail:gap-1",
            )}
          >
            {/* The same 60px square the pill's buttons and the rest of the foot
                use, so the face sits in the one icon column once labels are on. */}
            {/* Founder note 49: expanded, the face was arriving at the
                Avatar's full 64px — collapsed it reads at 44 because the
                circle button crops it — and 64 beside 16px text crowds the
                row. Capped here to the collapsed circle's own 44; the glyph
                box's centring then leaves a calm, even gap to the name, and
                the sidebar keeps passing the same server-rendered element
                (the override outranks the Avatar's size-16 by selector
                weight, so no prop has to travel). */}
            <span
              className={cn(
                RAIL_FOOT_GLYPH_BOX,
                /* The crop the button used to do (see above): h-full is the
                   button's own definite 44/48px, so the oversized face is
                   cut to the circle here instead of at the row's edge. */
                "h-full overflow-hidden rounded-full",
                "group-data-[expanded]/rail:[&_[data-slot=avatar]]:size-11"
              )}
            >
              {avatar}
            </span>
            {/* The name is mounted at every width and animated in BOTH
                directions (founder, note 15): it used to be `hidden` while
                collapsed, so the name vanished in frame 1 and the rail spent
                200ms narrowing around the gap. The trigger's accessible name
                is the aria-label at every width, so this stays aria-hidden. */}
            <span aria-hidden className={RAIL_FOOT_LABEL}>
              <span className={RAIL_FOOT_LABEL_TEXT}>{label}</span>
            </span>
          </DropdownMenuTrigger>
        </Tooltip>

        {/* Anchored to the trigger's logical start and opening upward: the
            trigger is the last thing in the rail, so there is nothing below it
            for a menu to use. */}
        <DropdownMenuContent align="start" side="top" className="w-60">
          {/* Not a menu item: it is a statement, not somewhere to go. */}
          <div className="px-2 py-1.5">
            {name && (
              <p className="truncate text-sm font-medium text-foreground">{name}</p>
            )}
            <p className="truncate text-xs text-muted-foreground">{role}</p>
          </div>
          {/* onSelect rather than an anchor: DropdownMenuItem renders its own
              glyph and label wrapper, so it cannot also take `asChild` and a
              <Link>. Reported as a gap in the primitive. */}
          {profileHref && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                icon={<UserRoundIcon aria-hidden />}
                onSelect={() => router.push(profileHref)}
              >
                {tProfile("title")}
              </DropdownMenuItem>
            </>
          )}

          <DropdownMenuSeparator />
          <DropdownMenuLabel>{tPrefs("language")}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={locale} onValueChange={chooseLanguage}>
            {LOCALES.map(({ code, label: endonym }) => (
              <DropdownMenuRadioItem key={code} value={code} lang={code}>
                {endonym}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>

          <DropdownMenuSeparator />
          <DropdownMenuLabel>{tPrefs("theme")}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={themeChoice} onValueChange={chooseTheme}>
            {THEMES.map(({ value, key }) => (
              <DropdownMenuRadioItem key={value} value={value}>
                {tPrefs(key)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>

          {support && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                icon={<LifeBuoyIcon aria-hidden />}
                onSelect={() => window.open("https://wa.me/96892329300", "_blank", "noopener,noreferrer")}
              >
                {t("support")}
              </DropdownMenuItem>
            </>
          )}

          <DropdownMenuSeparator />
          <DropdownMenuItem
            icon={<LogOutIcon aria-hidden />}
            onSelect={() => formRef.current?.requestSubmit()}
          >
            {t("signOut")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <form ref={formRef} action={signOutAction} className="hidden" />
    </>
  )
}
