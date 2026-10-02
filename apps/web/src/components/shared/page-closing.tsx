import { getTranslations } from "next-intl/server"

import { WHATSAPP_HREF, WhatsAppGlyph } from "@/components/chat/whatsapp"
import { Reveal } from "@/components/motion/reveal"
import { Section } from "@/components/shared/section"
import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"

/**
 * How every page of the site ends (the Oct 2026 spec): ONE action — book a
 * demo — and the WhatsApp number beside it, so a reader who would rather
 * message than fill a form never has to hunt for it. The words default to
 * the shared "Ready to see it?" line; a page may give its own.
 */
export async function PageClosing({
  title,
  body,
  cta,
  href = "/demo",
}: {
  title?: string
  body?: string
  cta?: string
  href?: string
}) {
  const t = await getTranslations("common.closing")

  return (
    <Section width="narrow" innerClassName="pt-8 pb-28 sm:pt-12 sm:pb-40">
      <Reveal>
        <div className="text-center">
          <hr className="rule-shimmer rule-shimmer-animate mx-auto w-16" aria-hidden="true" />
          <h2 className="text-h2 mt-6">{title ?? t("title")}</h2>
          <p className="text-lede text-muted-foreground mx-auto mt-4 max-w-xl text-balance">
            {body ?? t("body")}
          </p>
          <div className="mt-10 flex flex-col items-center gap-5">
            <Button variant="luminous" size="xl" asChild>
              <Link href={href}>{cta ?? t("cta")}</Link>
            </Button>
            <p className="text-muted-foreground text-sm">
              {t.rich("whatsapp", {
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
          </div>
        </div>
      </Reveal>
    </Section>
  )
}
