"use client"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"

/**
 * The programme's terms, folded under one heading ("Terms" / «الشروط») — all
 * of them, stated plainly, but beneath the offer rather than in front of it.
 */
export function ReferralTerms({
  title,
  items,
}: {
  title: string
  items: { key: string; text: string }[]
}) {
  return (
    <Accordion type="single" collapsible className="glass rounded-2xl px-6">
      <AccordionItem value="terms" className="border-0">
        <AccordionTrigger className="py-5 text-base">{title}</AccordionTrigger>
        <AccordionContent>
          <ul className="text-muted-foreground flex list-disc flex-col gap-2.5 ps-5 pb-4 text-sm leading-relaxed">
            {items.map((item) => (
              <li key={item.key}>{item.text}</li>
            ))}
          </ul>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  )
}
