"use client"

import { ChevronDown } from "lucide-react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { CURRENCIES, setCurrency, useCurrency, type CurrencyCode } from "@/lib/currency"

/* Flag artwork: Twemoji (jdecked/twemoji, CC-BY 4.0), bundled in /public/flags. */
function Flag({ code }: { code: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/flags/${code.toLowerCase()}.svg`}
      alt=""
      aria-hidden="true"
      // explicit box: with only w-auto the width is 0 until the SVG loads,
      // and the trigger label nudged sideways on first paint
      width={20}
      height={14}
      className="h-3.5 w-auto rounded-[2px]"
    />
  )
}

export function CurrencySwitcher({
  side,
}: {
  /** "top" in the mobile menu — the row sits at the sheet's foot, and a
   *  downward menu would run off the bottom of the screen. */
  side?: "top" | "bottom"
} = {}) {
  const t = useTranslations("common")
  const { code } = useCurrency()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* pointer-coarse: the ghost pill grows to a 40px-tall thumb target
            (height only — the bar's width budget on a 360px phone is spent) */}
        <Button
          variant="ghost"
          size="sm"
          className="pointer-coarse:h-10"
          aria-label={t("currency")}
        >
          <Flag code={code} />
          <span dir="ltr">{code}</span>
          <ChevronDown className="size-3 opacity-50 transition-transform duration-200 group-aria-expanded/button:rotate-180 max-sm:hidden" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        side={side}
        sideOffset={8}
        className="w-auto min-w-32 duration-200"
      >
        <DropdownMenuRadioGroup
          value={code}
          onValueChange={(value) => setCurrency(value as CurrencyCode)}
        >
          {CURRENCIES.map((entry) => (
            <DropdownMenuRadioItem key={entry.code} value={entry.code}>
              <Flag code={entry.code} />
              <span dir="ltr">{entry.code}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
