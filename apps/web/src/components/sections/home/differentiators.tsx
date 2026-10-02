import { getTranslations } from "next-intl/server"

import { Reveal } from "@/components/motion/reveal"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"

const ITEMS = ["cheques", "arabic", "brand", "minimum"] as const

/**
 * The four differentiators (the Oct 2026 spec §3.5), worded as contrasts. The
 * last carries its awkward half in writing — "no minimum" unit count, and the
 * least a month can cost — so nobody meets the 25 OMR floor for the first time
 * on an invoice.
 */
export async function HomeDifferentiators() {
  const t = await getTranslations("home.differentiators")

  return (
    <Section>
      <Reveal>
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} ledger={false} />
      </Reveal>
      <Reveal delay={0.1}>
        <ul className="mt-12 grid gap-5 md:grid-cols-2">
          {ITEMS.map((key) => (
            <li key={key} className="glass flex h-full flex-col rounded-3xl p-7 sm:p-9">
              <p className="text-eyebrow text-lumen">{t(`items.${key}.label`)}</p>
              <p className="font-heading mt-4 text-xl leading-snug font-light text-balance sm:text-2xl">
                {t(`items.${key}.body`)}
              </p>
              {key === "minimum" ? (
                <p className="text-muted-foreground mt-4 text-sm">{t("items.minimum.note")}</p>
              ) : null}
            </li>
          ))}
        </ul>
      </Reveal>
    </Section>
  )
}
