import type { Metadata } from "next"
import { getTranslations, setRequestLocale } from "next-intl/server"
import { MessageCircleIcon, MonitorPlayIcon, PresentationIcon, ShieldCheckIcon } from "lucide-react"

import { WHATSAPP_HREF, WhatsAppGlyph } from "@/components/chat/whatsapp"
import { ParallaxLayer } from "@/components/motion/parallax"
import { SilkVeil } from "@/components/motion/silk-veil"
import { DemoRequestForm } from "@/components/sections/demo/request-form"

import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import { getPathname, Link } from "@/i18n/navigation"
import type { Locale } from "@/i18n/routing"
import { pageMetadata } from "@/lib/metadata"

const STEPS = [
  { key: "s1", Icon: MessageCircleIcon },
  { key: "s2", Icon: PresentationIcon },
  { key: "s3", Icon: ShieldCheckIcon },
] as const

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  return pageMetadata(locale as Locale, "bookDemo", "/demo")
}

/**
 * /demo — the demo REQUEST (the Oct 2026 spec §10), the one action every page
 * of the site now ends on. The form files the enquiry straight into the
 * platform's admin pipeline as a lead due tomorrow. Beside it: what happens
 * next, the self-serve live demo for the visitor who would rather look first,
 * and the WhatsApp number for the one who would rather just message.
 */
export default async function BookDemoPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = await getTranslations("bookDemo")
  const liveDemoHref = getPathname({ locale: locale as Locale, href: "/live-demo" })

  return (
    <main id="main" className="flex-1">
      <Section
        drift={false}
        /* the hero shell's under-the-header trick without its 64svh height:
           here the form is the point, and it should start above the fold */
        className="bg-aurora-hero -mt-16 flex items-center overflow-hidden pt-16 *:w-full"
        innerClassName="pt-20 pb-8 sm:pt-24 sm:pb-10"
      >
        <ParallaxLayer factor={0.4} className="absolute inset-x-0 -inset-y-[18%]">
          <SilkVeil />
        </ParallaxLayer>
        <div className="animate-hero-enter relative">
          <SectionHeading
            as="h1"
            eyebrow={t("hero.eyebrow")}
            title={t("hero.title")}
            lede={t("hero.lede")}
            ledger={false}
          />
        </div>
      </Section>

      <Section width="default" drift={false} innerClassName="pt-6 pb-28 sm:pt-10 sm:pb-36">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-12">
          <div className="glass rounded-3xl p-6 sm:p-8">
            <DemoRequestForm liveDemoHref={liveDemoHref} />
          </div>

          <aside className="flex flex-col gap-6">
            <div>
              <h2 className="text-h3">{t("aside.title")}</h2>
              <ol className="mt-5 space-y-5">
                {STEPS.map(({ key, Icon }) => (
                  <li key={key} className="flex gap-4">
                    <span
                      aria-hidden="true"
                      className="bg-ice-veil text-foreground/90 flex size-10 shrink-0 items-center justify-center rounded-full"
                    >
                      <Icon className="size-5" />
                    </span>
                    <div>
                      <h3 className="text-base font-medium">{t(`aside.${key}.title`)}</h3>
                      <p className="text-muted-foreground mt-1 text-sm leading-relaxed">
                        {t(`aside.${key}.body`)}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <div className="glass rounded-2xl p-5">
              <div className="flex items-start gap-4">
                <span
                  aria-hidden="true"
                  className="bg-ice-veil text-foreground/90 flex size-10 shrink-0 items-center justify-center rounded-full"
                >
                  <MonitorPlayIcon className="size-5" />
                </span>
                <div>
                  <h3 className="text-base font-medium">{t("aside.liveTitle")}</h3>
                  <p className="text-muted-foreground mt-1 text-sm leading-relaxed">
                    {t("aside.liveBody")}
                  </p>
                  <Link
                    href="/live-demo"
                    className="text-lumen mt-3 inline-block text-sm font-medium underline-offset-4 hover:underline"
                  >
                    {t("aside.liveCta")}
                  </Link>
                </div>
              </div>
            </div>

            <p className="text-muted-foreground text-sm">
              {t.rich("aside.whatsapp", {
                wa: (chunks) => (
                  <a
                    href={WHATSAPP_HREF}
                    target="_blank"
                    rel="noopener noreferrer"
                    dir="ltr"
                    className="text-foreground inline-flex items-center gap-1.5 font-medium underline-offset-4 hover:underline"
                  >
                    <WhatsAppGlyph className="size-4" />
                    {chunks}
                  </a>
                ),
              })}
            </p>
          </aside>
        </div>
      </Section>
    </main>
  )
}
