import { getTranslations } from "next-intl/server"
import { ArrowRightIcon, Building2Icon, HandshakeIcon } from "lucide-react"

import { Reveal } from "@/components/motion/reveal"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import { Link } from "@/i18n/navigation"

const MODULES = [
  { key: "rental", href: "/rental", Icon: Building2Icon },
  { key: "sales", href: "/sales", Icon: HandshakeIcon },
] as const

/**
 * One platform, two modules (the Oct 2026 spec §3.3) — never two products.
 * Two large cards side by side, each linking to its page, and the one line
 * that settles the question every office asks: take what you need, or both.
 * Hover is elevation only, as on every card of the site.
 */
export async function HomeModules() {
  const t = await getTranslations("home.modules")

  return (
    <Section>
      <Reveal>
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} ledger={false} />
      </Reveal>
      <Reveal delay={0.1}>
        <div className="mt-12 grid gap-5 lg:grid-cols-2">
          {MODULES.map(({ key, href, Icon }) => (
            <article
              key={key}
              className="glass flex h-full flex-col rounded-3xl p-7 transition-transform duration-300 hover:-translate-y-[3px] motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:p-10"
            >
              <span
                aria-hidden="true"
                className="bg-ice-veil text-foreground/90 flex size-12 items-center justify-center rounded-2xl"
              >
                <Icon className="size-6" />
              </span>
              <h3 className="text-h3 mt-6">{t(`${key}.name`)}</h3>
              <p className="text-muted-foreground mt-3 flex-1 leading-relaxed">{t(`${key}.body`)}</p>
              <Link
                href={href}
                className="text-lumen mt-8 inline-flex items-center gap-2 self-start text-sm font-medium underline-offset-4 hover:underline"
              >
                {t(`${key}.link`)}
                <ArrowRightIcon aria-hidden="true" className="size-4 rtl:-scale-x-100" />
              </Link>
            </article>
          ))}
        </div>
        <p className="text-h3 mt-12 text-center">{t("both")}</p>
      </Reveal>
    </Section>
  )
}
