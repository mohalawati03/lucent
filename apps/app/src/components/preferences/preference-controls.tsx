import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { resolveLocale } from "@/i18n/locale"
import { currentPath } from "@/lib/preferences"
import { resolveThemeChoice } from "@/lib/theme-preference"
import { cn } from "@/lib/utils"

import { setLanguagePreference, setThemePreference } from "./actions"
import { ChoiceGroup } from "./choice-group"

/**
 * The two preferences, together, in one small block. They belong on the
 * surfaces that have NO workspace header of their own: the login and invite
 * screens and the platform-admin bar. A person arriving at a sign-in page is
 * the most likely person in the product to want Arabic, and the least likely to
 * have anyone to ask (§8.15).
 *
 * Phase 6 (#4): this used to be mounted a second time in the sidebar footer,
 * under the user's name. The staff and portal shells both carry
 * <LanguageSwitcher /> and <ThemeToggle /> top-end in the header, so that copy
 * was a duplicate of a control already on screen — and a three-segment track
 * plus a two-segment track is a lot of furniture to put in the quietest corner
 * of the chrome. The header pair is now the only theme/language control inside
 * the workspace.
 *
 * `stacked` is for a narrow column (roughly under 16rem) where the two groups
 * cannot sit side by side. Everywhere else they wrap when they must, which at
 * 360px they do.
 */
export const PreferenceControls = async ({
  stacked = false,
  className,
}: {
  stacked?: boolean
  className?: string
}) => {
  const t = await getTranslations("preferences")
  const [locale, theme, path] = await Promise.all([
    resolveLocale(),
    resolveThemeChoice(),
    currentPath(),
  ])

  const icon = "size-3.5"

  return (
    <div
      className={cn(
        "flex gap-2",
        stacked ? "flex-col items-stretch" : "flex-wrap items-center",
        className
      )}
    >
      <ChoiceGroup
        action={setThemePreference}
        name="theme"
        value={theme}
        path={path}
        label={t("theme")}
        applyTheme
        choices={[
          { value: "light", label: t("themeLight"), icon: <SunIcon className={icon} aria-hidden /> },
          { value: "dark", label: t("themeDark"), icon: <MoonIcon className={icon} aria-hidden /> },
          {
            value: "system",
            label: t("themeSystem"),
            icon: <MonitorIcon className={icon} aria-hidden />,
          },
        ]}
      />

      {/* Each language is written in its own script and never translated: a
          reader looking for Arabic is looking for the word العربية, not for
          whatever the interface currently calls it. */}
      <ChoiceGroup
        action={setLanguagePreference}
        name="language"
        value={locale}
        path={path}
        label={t("language")}
        choices={[
          { value: "en", label: t("languageEnglish") },
          { value: "ar", label: t("languageArabic") },
        ]}
      />
    </div>
  )
}
