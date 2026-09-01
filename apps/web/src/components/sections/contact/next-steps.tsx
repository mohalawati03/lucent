import { Building2, MailCheck, MessagesSquare, type LucideIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { Reveal } from "@/components/motion/reveal"
import { StepPath } from "@/components/motion/step-path"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"

const STEPS: { key: string; icon: LucideIcon }[] = [
  { key: "s1", icon: MailCheck },
  { key: "s2", icon: MessagesSquare },
  { key: "s3", icon: Building2 },
]

/**
 * What sending the form actually sets in motion — sixth reading, and the one
 * built for BEAUTY rather than restraint (the founder's word), then tuned
 * to their eye: the road of light stays, ON the page's own ground — no
 * band — and the curve is one calm symmetric arc rather than a wave, with
 * the three lit stations riding it at even heights. Each station: the glyph
 * in its ring, the title, one whispered line. The time chips are gone.
 *
 * The drawn road and its nodes live in StepPath (client, scroll-driven);
 * this file owns the words.
 */
export async function ContactNextSteps() {
  const t = await getTranslations("contact.next")

  return (
    <Section>
      <Reveal>
        <SectionHeading
          eyebrow={t("eyebrow")}
          title={t("title")}
          lede={t("lede")}
          ledger={false}
        />
      </Reveal>

      <Reveal delay={0.1} className="mt-16">
        <StepPath
          steps={STEPS.map(({ key, icon: Icon }) => ({
            title: t(`steps.${key}.title`),
            body: t(`steps.${key}.body`),
            icon: <Icon className="size-5" aria-hidden="true" />,
          }))}
        />
      </Reveal>
    </Section>
  )
}
