import { getTranslations } from "next-intl/server"

import { SilkVeil } from "@/components/motion/silk-veil"
import { StaggerGroup, StaggerItem } from "@/components/motion/stagger-group"
import { Section } from "@/components/shared/section"
import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"

/**
 * The shared end-of-page conversion band. Body copy varies per page;
 * the button never does — one accent action, sitewide.
 * `seal` renders the brand tagline above the title as a quiet mark of close.
 * The silk finale: the hero's SilkVeil returns behind this band (band-only
 * WebGL instance, viewport-paused); the CSS aurora beneath stays as the
 * no-WebGL fallback.
 */
export async function CtaBand({
  title,
  body,
  seal,
  secondaryLabel,
  secondaryHref,
}: {
  title: string
  body?: string
  seal?: string
  secondaryLabel?: string
  secondaryHref?: string
}) {
  const t = await getTranslations("common.cta")

  return (
    <Section className="bg-aurora-hero grain overflow-hidden" width="narrow">
      <SilkVeil scrim={false} />

      <StaggerGroup stagger={0.09} className="relative flex flex-col items-center text-center">
        {seal ? (
          <StaggerItem preset="fade">
            <p className="font-heading text-lumen mb-6 text-sm">{seal}</p>
          </StaggerItem>
        ) : null}
        <StaggerItem preset="lucent">
          <h2 className="text-h1 mt-6">{title}</h2>
        </StaggerItem>
        {body ? (
          <StaggerItem>
            <p className="text-lede text-muted-foreground mt-5 max-w-xl text-balance">{body}</p>
          </StaggerItem>
        ) : null}
        <StaggerItem>
          {/* phone: full-width stacked actions; sm restores the pair */}
          <div className="mx-auto mt-9 flex w-full max-w-xs flex-col items-stretch justify-center gap-3 sm:w-auto sm:max-w-none sm:flex-row sm:items-center">
            <Button variant="luminous" size="xl" className="w-full sm:w-auto" asChild>
              <Link href="/contact">{t("requestAccess")}</Link>
            </Button>
            {secondaryLabel && secondaryHref ? (
              <Button variant="outline" size="xl" className="w-full sm:w-auto" asChild>
                <Link href={secondaryHref}>{secondaryLabel}</Link>
              </Button>
            ) : null}
          </div>
        </StaggerItem>
      </StaggerGroup>
    </Section>
  )
}
