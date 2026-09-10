"use client"

import { ChevronDown, Languages } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { usePathname, useRouter } from "@/i18n/navigation"

/* Endonyms — a language's name renders in that language, never translated. */
const LOCALES = [
  { code: "en", label: "English" },
  { code: "ar", label: "العربية" },
] as const

export function LocaleSwitcher({
  side,
}: {
  /** "top" in the mobile menu, where the row sits at the sheet's foot and a
   *  downward menu would run off the screen's bottom edge. */
  side?: "top" | "bottom"
} = {}) {
  const t = useTranslations("common")
  const locale = useLocale()
  const router = useRouter()
  const pathname = usePathname()

  const current = LOCALES.find((entry) => entry.code === locale) ?? LOCALES[0]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* pointer-coarse: 40px-tall thumb target, height only — see the
            currency switcher beside it */}
        <Button
          variant="ghost"
          size="sm"
          className="pointer-coarse:h-10"
          aria-label={t("language")}
        >
          <Languages className="size-4 opacity-70" />
          <span
            lang={current.code}
            className={
              current.code === "ar"
                ? "font-[family-name:var(--font-arabic)]"
                : undefined
            }
          >
            {current.label}
          </span>
          <ChevronDown className="size-3 opacity-50 transition-transform duration-200 group-aria-expanded/button:rotate-180 max-sm:hidden" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        side={side}
        sideOffset={8}
        className="w-auto min-w-36 duration-200"
      >
        <DropdownMenuRadioGroup
          value={locale}
          onValueChange={(value) => {
            if (value === locale) return
            // preserve the query string (e.g. /contact?system=property) across
            // locales, and keep the reader's place: scroll: false stops Next
            // from jumping to the top when the locale swaps.
            router.replace(`${pathname}${window.location.search}`, {
              locale: value as (typeof LOCALES)[number]["code"],
              scroll: false,
            })
          }}
        >
          {LOCALES.map(({ code, label }) => (
            <DropdownMenuRadioItem
              key={code}
              value={code}
              lang={code}
              className={
                code === "ar" ? "font-[family-name:var(--font-arabic)]" : undefined
              }
            >
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
