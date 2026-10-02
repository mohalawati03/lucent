import { acceptableUseAr } from "./acceptable-use.ar"
import { acceptableUseEn } from "./acceptable-use.en"
import { dpaAr } from "./dpa.ar"
import { dpaEn } from "./dpa.en"
import { privacyAr } from "./privacy.ar"
import { privacyEn } from "./privacy.en"
import { refundsAr } from "./refunds.ar"
import { refundsEn } from "./refunds.en"
import { slaAr } from "./sla.ar"
import { slaEn } from "./sla.en"
import { termsAr } from "./terms.ar"
import { termsEn } from "./terms.en"
import type { LegalDoc, LegalSlug } from "./types"

export { LEGAL_SLUGS, type LegalSlug } from "./types"

const DOCS: Record<LegalSlug, { en: LegalDoc; ar: LegalDoc }> = {
  terms: { en: termsEn, ar: termsAr },
  privacy: { en: privacyEn, ar: privacyAr },
  refunds: { en: refundsEn, ar: refundsAr },
  sla: { en: slaEn, ar: slaAr },
  "acceptable-use": { en: acceptableUseEn, ar: acceptableUseAr },
  dpa: { en: dpaEn, ar: dpaAr },
}

if (process.env.NODE_ENV !== "production") {
  for (const [slug, docs] of Object.entries(DOCS)) {
    const en = docs.en.sections.map((section) => section.id).join(", ")
    const ar = docs.ar.sections.map((section) => section.id).join(", ")
    if (en !== ar || docs.en.version !== docs.ar.version || docs.en.updated !== docs.ar.updated) {
      console.error(
        `[legal] "${slug}" differs between locales (sections, version or date).\n  en: [${en}]\n  ar: [${ar}]`
      )
    }
  }
}

export function getLegalDoc(slug: LegalSlug, locale: string): LegalDoc {
  return DOCS[slug][locale === "ar" ? "ar" : "en"]
}
