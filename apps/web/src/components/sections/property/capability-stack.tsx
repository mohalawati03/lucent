import {
  Building2,
  CreditCard,
  Palette,
  ScrollText,
  Users,
  type LucideIcon,
} from "lucide-react"
import { getTranslations } from "next-intl/server"

import { Reveal } from "@/components/motion/reveal"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"

import { CapabilityExpander, type Capability } from "./capability-expander"
import {
  BrandVignette,
  ChainVignette,
  ChequeVignette,
  LeaseVignette,
  PortalsVignette,
} from "./deep-features"

const ICONS: Record<string, LucideIcon> = {
  management: Building2,
  cheques: CreditCard,
  contracts: ScrollText,
  owners: Users,
  whiteLabel: Palette,
}

const POINTS = ["p1", "p2", "p3", "p4"] as const

/**
 * "Everything a property business runs on." — the platform page's depth,
 * folded into one interactive section at the founder's call: five cards,
 * and scrolling through the section opens each in turn with the whole story
 * that used to be its own section — copy, points and diagram. The scroll
 * machinery lives in CapabilityExpander; this file only gathers the five
 * capabilities' server-rendered content.
 */
export async function PropertyCapabilityStack() {
  const t = await getTranslations("property.features")
  const deep = await getTranslations("property.deep")

  const VIGNETTES: Record<string, React.ReactNode> = {
    management: <ChainVignette t={deep} />,
    cheques: <ChequeVignette t={deep} />,
    contracts: <LeaseVignette t={deep} />,
    owners: <PortalsVignette t={deep} />,
    whiteLabel: <BrandVignette t={deep} />,
  }

  const items: Capability[] = (
    ["management", "cheques", "contracts", "owners", "whiteLabel"] as const
  ).map((key) => {
    const Icon = ICONS[key]
    return {
      key,
      title: deep(`${key}.title`),
      eyebrow: deep(`${key}.eyebrow`),
      body: deep(`${key}.body`),
      points: POINTS.map((point) => deep(`${key}.points.${point}`)),
      short: deep(`${key}.short`),
      vignette: VIGNETTES[key],
      icon: <Icon className="size-5" aria-hidden="true" />,
    }
  })

  return (
    <Section innerClassName="pt-6 pb-10 sm:pt-10 sm:pb-12">
      {/* no heading out here: from lg the expander draws the title on its own
          sticky stage, so title and cards share one viewport. The stacked
          rendering (phones, reduced motion) still needs one. */}
      <Reveal className="lg:hidden">
        <SectionHeading title={t("title")} />
      </Reveal>
      <div className="mt-12 lg:mt-0">
        <CapabilityExpander items={items} title={t("title")} />
      </div>
    </Section>
  )
}
