"use client"

import { useTranslations } from "next-intl"

/**
 * Client component so the copyright year is the visitor's year, not the
 * year of the last static build.
 */
export function FooterRights() {
  const t = useTranslations("footer")

  return <p suppressHydrationWarning>{t("rights", { year: new Date().getFullYear() })}</p>
}
