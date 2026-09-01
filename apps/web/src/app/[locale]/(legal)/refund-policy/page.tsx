import type { Metadata } from "next"
import { setRequestLocale } from "next-intl/server"

import { LegalArticle } from "@/components/legal/legal-article"
import { getLegalDoc } from "@/content/legal"
import type { Locale } from "@/i18n/routing"
import { legalMetadata } from "@/lib/metadata"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return legalMetadata(locale as Locale, "refunds", "/refund-policy")
}

export default async function RefundPolicyPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  return <LegalArticle doc={getLegalDoc("refund-policy", locale)} />
}
