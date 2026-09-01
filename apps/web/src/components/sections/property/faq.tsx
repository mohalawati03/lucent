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

/* q6 is the free-migration answer. It sits LAST on purpose: the visitor
   who scrolls this far has already decided the platform might fit, and the
   last doubt before "join us" is the cost of leaving the spreadsheets
   behind. Saying plainly that we do the move, at no charge, is the note
   the section should end on. */
const QUESTIONS = ["q1", "q2", "q3", "q4", "q5", "q6"] as const

/* The header nav's hover underline (nav-links.tsx), on a question: the line
   grows from the logical start under the question text only — never under
   the chevron — and answers to the whole row's hover through the trigger's
   own group. */
const questionUnderline =
  "relative after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:rounded-full after:origin-left rtl:after:origin-right after:scale-x-0 " +
  /* bg-current, sitewide rule: the underline wears the question's own text
     colour on hover, never a separate accent */
  "after:bg-current after:transition-transform after:duration-300 after:ease-out motion-reduce:after:transition-none " +
  "group-hover/accordion-trigger:after:scale-x-100 group-focus-visible/accordion-trigger:after:scale-x-100"

export async function PropertyFaq() {
  const t = await getTranslations("property.faq")

  return (
    <Section width="narrow">
      <Reveal>
        <SectionHeading title={t("title")} />

        <Accordion type="single" collapsible className="mt-14">
          {QUESTIONS.map((question) => (
            // The wrapper carries the divider: inside it the item is an only
            // child, so AccordionItem's own not-last:border-b never applies.
            <div key={question} className="not-last:border-b">
              <AccordionItem value={question}>
                {/* cursor-pointer: the row is a real button, and v4's
                    preflight leaves buttons on the arrow cursor */}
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
