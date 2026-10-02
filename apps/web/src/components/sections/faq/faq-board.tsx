"use client"

import * as React from "react"
import { AnimatePresence } from "motion/react"
import * as Motion from "motion/react-m"
import { useTranslations } from "next-intl"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { EASE } from "@/lib/motion"
import { cn } from "@/lib/utils"

export type FaqGroup = { key: string; label: string; questions: string[] }

/* The header nav's hover underline (nav-links.tsx), on a question: the line
   grows from the logical start under the question text only — never under
   the chevron — and answers to the whole row's hover through the trigger's
   own group. bg-current, sitewide rule: the underline always wears the
   text's own hover colour, never a separate accent. */
const questionUnderline =
  "relative after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:rounded-full after:origin-left rtl:after:origin-right after:scale-x-0 " +
  "after:bg-current after:transition-transform after:duration-300 after:ease-out motion-reduce:after:transition-none " +
  "group-hover/accordion-trigger:after:scale-x-100 group-focus-visible/accordion-trigger:after:scale-x-100"

/**
 * The questions, sorted into a few calm groups. The group rail sits on the
 * start side (a row of pills on small screens) and the answers crossfade
 * in place, so the page never jumps as the visitor moves between them.
 */
export function FaqBoard({ groups }: { groups: FaqGroup[] }) {
  const t = useTranslations("faq.groups")
  const reduced = useReducedMotionSafe()
  const [active, setActive] = React.useState(groups[0]?.key ?? "")

  const current = groups.find((group) => group.key === active) ?? groups[0]

  return (
    <div className="mt-14 grid gap-10 lg:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] lg:gap-16">
      {/* the rail of groups */}
      <div
        role="tablist"
        aria-orientation="vertical"
        className="flex flex-wrap justify-center gap-2 lg:flex-col lg:justify-start lg:gap-1"
      >
        {groups.map(({ key, label }) => {
          const selected = key === active
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`faq-panel-${key}`}
              id={`faq-tab-${key}`}
              onClick={() => setActive(key)}
              className={cn(
                /* cursor-pointer: v4 preflight parks <button> on the arrow
                   cursor, and the founder wants every clickable FAQ control
                   to say so under the hand */
                "relative cursor-pointer rounded-full px-4 py-2.5 text-start text-sm transition-colors duration-200",
                "lg:rounded-lg",
                selected
                  ? /* Round 7, the founder: --lumen was "way too blue" — he
                       asked for "more blue silky or icy blue", a PALE icy
                       tint rather than the saturated brand accent. That is
                       exactly what --rime is for: the palette calls it "SKY —
                       the solid pill FILL", the one ice grade defined as a
                       fill and never as text, and --rime-foreground is the
                       ink that ships with it. So the pair moves one family
                       over — bg-rime / text-rime-foreground instead of
                       bg-lumen / --lumen-contrast — and stays a PAIR, so it
                       keeps travelling together through both themes and
                       through any band scope (both tokens are re-pointed in
                       .dark, .band-night and .band-inverse together).
                       Still brand, never gray and never the ink pill the
                       founder walked back in round 5: Rime is the ice
                       signature, just the quiet end of it.
                       CONTRAST, from the palette's own measurements: ink on
                       Rime is 12.71:1 in daylight and the cool white on the
                       dark Rime is 9.43:1 — both clear of AA with room, and
                       comfortably louder than the muted rung an unselected
                       row wears. */
                    "bg-rime text-rime-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-secondary/50"
              )}
            >
              <span className="relative">{label}</span>
            </button>
          )
        })}
      </div>

      {/* the answers */}
      <div className="grid">
        {/* A HEIGHT FLOOR, not decoration. The groups hold four or five
            questions, so switching between them changed the column's height
            and everything below — including the page's closing invitation —
            slid up and down. Every group is laid over this same grid cell,
            invisible; the cell is therefore always as tall as the longest
            list, whichever group is showing. visibility:hidden rather than a
            measured min-height: it is exact by construction and survives
            translation into Arabic, where the questions wrap differently. */}
        {groups.map((group) => (
          <div key={group.key} aria-hidden="true" className="invisible [grid-area:1/1]">
            <Accordion type="single" collapsible>
              {group.questions.map((question) => (
                <div key={question} className="not-last:ledger-edge">
                  <AccordionItem value={question}>
                    <AccordionTrigger className="py-4 text-start text-base">
                      {t(`${group.key}.items.${question}.q`)}
                    </AccordionTrigger>
                  </AccordionItem>
                </div>
              ))}
            </Accordion>
          </div>
        ))}

        <AnimatePresence mode="wait" initial={false}>
          <Motion.div
            className="[grid-area:1/1]"
            key={current.key}
            id={`faq-panel-${current.key}`}
            role="tabpanel"
            aria-labelledby={`faq-tab-${current.key}`}
            initial={reduced ? undefined : { opacity: 0, y: 8 }}
            animate={reduced ? undefined : { opacity: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.28, ease: EASE }}
          >
            <Accordion type="single" collapsible>
              {current.questions.map((question) => (
                // The wrapper carries the divider so the item stays an only
                // child, and the divider is the ledger edge: the rows of an
                // answer list are a ledger, and they take its hairline.
                <div key={question} className="not-last:ledger-edge">
                  <AccordionItem value={question}>
                    {/* cursor-pointer: the row is a real button, and v4's
                        preflight leaves buttons on the arrow cursor */}
                    <AccordionTrigger className="cursor-pointer py-4 text-start text-base hover:no-underline">
                      <span className={questionUnderline}>
                        {t(`${current.key}.items.${question}.q`)}
                      </span>
                    </AccordionTrigger>
                    <AccordionContent className="text-muted-foreground pb-5 leading-relaxed">
                      {t(`${current.key}.items.${question}.a`)}
                    </AccordionContent>
                  </AccordionItem>
                </div>
              ))}
            </Accordion>
          </Motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}
