import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { setRequestLocale } from "next-intl/server"

import { LegalArticle } from "@/components/legal/legal-article"
import { getLegalDoc, LEGAL_SLUGS, type LegalSlug } from "@/content/legal"
import type { Locale } from "@/i18n/routing"
import { legalMetadata } from "@/lib/metadata"

const isSlug = (value: string): value is LegalSlug =>
  (LEGAL_SLUGS as readonly string[]).includes(value)

export function generateStaticParams() {
  return LEGAL_SLUGS.map((slug) => ({ slug }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>
}): Promise<Metadata> {
  const { locale, slug } = await params
  if (!isSlug(slug)) return {}
  return legalMetadata(locale as Locale, slug, `/legal/${slug}`)
}

/**
 * The six policy pages (the Oct 2026 spec §8): terms, privacy, refunds, SLA,
 * acceptable use and the DPA, each in Arabic and English, at /legal/<slug>.
 * The old /terms, /privacy and /refund-policy addresses redirect here
 * permanently (next.config.ts).
 */
export default async function LegalPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>
}) {
  const { locale, slug } = await params
  if (!isSlug(slug)) notFound()
  setRequestLocale(locale)

  return <LegalArticle doc={getLegalDoc(slug, locale)} />
}
