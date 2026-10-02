import { getTranslations } from "next-intl/server"
import { CheckIcon, GraduationCapIcon, GlobeIcon, DatabaseIcon } from "lucide-react"

import { Reveal } from "@/components/motion/reveal"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"

const ITEMS = [
  "modules",
  "portals",
  "staff",
  "owners",
  "tenants",
  "customers",
  "developers",
  "brand",
  "languages",
  "alerts",
  "export",
  "support",
] as const

const FEES = [
  { key: "setup", Icon: DatabaseIcon },
  { key: "training", Icon: GraduationCapIcon },
  { key: "domain", Icon: GlobeIcon },
] as const

/**
 * "Everything" (spec §7.4): there are no plans and no gated features, so the
 * list is the whole product — and the one sentence under it is the point of
 * the section: the unit count is the only variable.
 */
export async function PricingIncluded() {
  const t = await getTranslations("pricing.included")

  return (
    <Section width="default" innerClassName="pt-16 pb-12 sm:pt-24 sm:pb-16">
      <Reveal>
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} lede={t("lede")} ledger={false} />
      </Reveal>
      <Reveal delay={0.1}>
        <ul className="mx-auto mt-12 grid max-w-4xl gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          {ITEMS.map((item) => (
            <li key={item} className="flex items-start gap-3 text-sm">
              <span
                aria-hidden="true"
                className="bg-sage/12 text-sage mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full"
              >
                <CheckIcon className="size-3.5" strokeWidth={2.5} />
              </span>
              <span>{t(`items.${item}`)}</span>
            </li>
          ))}
        </ul>
        <p className="text-h3 mx-auto mt-12 max-w-2xl text-center text-balance">{t("only")}</p>
      </Reveal>
    </Section>
  )
}

/**
 * No setup, migration or training fee (spec §7.6) — its own band, because a
 * prospect assumes there is one. The three things that usually carry a fee
 * are named, each with what is actually included.
 */
export async function PricingFees() {
  const t = await getTranslations("pricing.fees")

  return (
    <Section width="default" innerClassName="pt-12 pb-16 sm:pt-16 sm:pb-24">
      <Reveal>
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} lede={t("lede")} ledger={false} />
      </Reveal>
      <Reveal delay={0.1}>
        <ul className="mx-auto mt-12 grid max-w-5xl gap-4 md:grid-cols-3 md:gap-5">
          {FEES.map(({ key, Icon }) => (
            <li key={key} className="glass flex h-full flex-col gap-3 rounded-2xl p-6">
              <span
                aria-hidden="true"
                className="bg-ice-veil text-foreground/90 flex size-10 items-center justify-center rounded-full"
              >
                <Icon className="size-5" />
              </span>
              <h3 className="text-base font-medium">{t(`items.${key}.title`)}</h3>
              <p className="text-muted-foreground text-sm leading-relaxed">
                {t(`items.${key}.body`)}
              </p>
            </li>
          ))}
        </ul>
      </Reveal>
    </Section>
  )
}
