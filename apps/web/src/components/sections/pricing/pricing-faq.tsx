import { getTranslations } from "next-intl/server"

import { Reveal } from "@/components/motion/reveal"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"

/* The spec's seven pricing questions (§7.7), in its order. q3 — "can I
   archive a let unit to lower my bill?" — is the awkward one, answered
   plainly on purpose. */
export const PRICING_QUESTIONS = ["q1", "q2", "q3", "q4", "q5", "q6", "q7"] as const

/* the underline the rest of the site's questions wear (property/faq.tsx) */
const questionUnderline =
  "relative after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:rounded-full after:origin-left rtl:after:origin-right after:scale-x-0 " +
  "after:bg-current after:transition-transform after:duration-300 after:ease-out motion-reduce:after:transition-none " +
  "group-hover/accordion-trigger:after:scale-x-100 group-focus-visible/accordion-trigger:after:scale-x-100"

export async function PricingFaq() {
  const t = await getTranslations("pricing.faq")

  return (
    <Section width="narrow" innerClassName="pt-12 pb-12 sm:pt-16 sm:pb-16">
      <Reveal>
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} ledger={false} />
        <Accordion type="single" collapsible className="mt-12">
          {PRICING_QUESTIONS.map((question) => (
            <div key={question} className="not-last:border-b">
              <AccordionItem value={question}>
                <AccordionTrigger className="cursor-pointer py-4 text-base hover:no-underline">
                  <span className={questionUnderline}>{t(`${question}.q`)}</span>
                </AccordionTrigger>
                <AccordionContent className="text-muted-foreground pb-4 leading-relaxed">
                  {t(`${question}.a`)}
                </AccordionContent>
              </AccordionItem>
            </div>
          ))}
        </Accordion>
      </Reveal>
    </Section>
  )
}
