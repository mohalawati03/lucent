"use client"

import { useTranslations } from "next-intl"
import { PrinterIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { DropdownMenuItem } from "@/components/ui/dropdown"

/**
 * These offices print (§8.16). The unit and contract pages carry a print
 * stylesheet; this is the control that reaches it. Hidden from the print output
 * itself.
 *
 * `asMenuItem` is the record page's shape for it: printing is not one of the two
 * things an office does to a unit fifty times a day, so it sits in the actions
 * menu rather than in the header row (§6.2).
 */
export const PrintButton = ({ asMenuItem = false }: { asMenuItem?: boolean }) => {
  const t = useTranslations("property.units")

  if (asMenuItem) {
    return (
      <DropdownMenuItem
        icon={<PrinterIcon aria-hidden />}
        onSelect={() => window.print()}
      >
        {t("print")}
      </DropdownMenuItem>
    )
  }

  return (
    <Button type="button" variant="outline" onClick={() => window.print()}>
      <PrinterIcon aria-hidden />
      {t("print")}
    </Button>
  )
}
