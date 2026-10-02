import { getTranslations } from "next-intl/server"
import {
  FileSignatureIcon,
  GlobeIcon,
  KeyRoundIcon,
  LayoutGridIcon,
  ReceiptTextIcon,
  UserRoundIcon,
} from "lucide-react"

import { Reveal } from "@/components/motion/reveal"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import { Link } from "@/i18n/navigation"

/* The spec's six (§3.4), each pointing at where it is explained in full. */
const FEATURES = [
  { key: "cheques", href: "/rental#cheques", Icon: ReceiptTextIcon },
  { key: "contracts", href: "/rental#contracts", Icon: FileSignatureIcon },
  { key: "owners", href: "/rental#owner-portal", Icon: UserRoundIcon },
  { key: "tenants", href: "/rental#tenant-portal", Icon: KeyRoundIcon },
  { key: "listings", href: "/sales#listings", Icon: GlobeIcon },
  { key: "developers", href: "/developers", Icon: LayoutGridIcon },
] as const

export async function HomeFeatureStrip() {
  const t = await getTranslations("home.features")

  return (
    <Section>
      <Reveal>
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} ledger={false} />
      </Reveal>
      <Reveal delay={0.1}>
        <ul className="mt-12 grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ key, href, Icon }) => (
            <li key={key} className="flex gap-4">
              <span
                aria-hidden="true"
                className="bg-ice-veil text-foreground/90 flex size-11 shrink-0 items-center justify-center rounded-xl"
              >
                <Icon className="size-5" />
              </span>
              <div>
                <h3 className="text-base font-medium">
                  <Link href={href} className="underline-offset-4 hover:underline">
                    {t(`items.${key}.title`)}
                  </Link>
                </h3>
                <p className="text-muted-foreground mt-1 text-sm leading-relaxed">
                  {t(`items.${key}.body`)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </Reveal>
    </Section>
  )
}
