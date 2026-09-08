import { getTranslations } from "next-intl/server"

import { Parallax } from "@/components/motion/parallax"
import { StaggerGroup, StaggerItem } from "@/components/motion/stagger-group"
import { SignatureDraw } from "@/components/sections/about/signature-draw"
import { FramedImage } from "@/components/shared/framed-image"
import { Section } from "@/components/shared/section"

/**
 * The letter breathes: the portrait drifts on parallax while the
 * paragraphs arrive one by one, closing on the drawn signature.
 */
export async function FounderLetter() {
  const t = await getTranslations("about.letter")

  return (
    <Section innerClassName="max-w-4xl">
      <div className="grid items-start gap-12 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-20">
        <Parallax y={30} scaleFrom={1.03}>
          <FramedImage
            src="/images/founder-portrait.jpg"
            alt={t("portraitAlt")}
            width={1120}
            height={1400}
            sizes="(min-width: 1024px) 40vw, 100vw"
            /* it lands near the fold and measures as the page's LCP */
            priority
          />
        </Parallax>

        <StaggerGroup stagger={0.12}>
          <StaggerItem>
            <h2 className="text-eyebrow text-lumen">{t("title")}</h2>
          </StaggerItem>
          <StaggerItem>
            <p className="text-lede mt-10 leading-loose">{t("p1")}</p>
          </StaggerItem>
          <StaggerItem>
            <p className="text-lede mt-6 leading-loose">{t("p2")}</p>
          </StaggerItem>
          <StaggerItem preset="lucent">
            <p className="font-heading text-muted-foreground mt-12">{t("signature")}</p>
            {/* the drawn signature ends the letter on its own — a rule under
                it read as a second, competing underline */}
            <SignatureDraw className="mt-2" />
          </StaggerItem>
        </StaggerGroup>
      </div>
    </Section>
  )
}
