import { CheckIcon } from "lucide-react"

import { Reveal } from "@/components/motion/reveal"
import { cn } from "@/lib/utils"

/**
 * One feature of a module page (/rental, /sales): its number, its name and
 * what it does in a sentence or two on one side; on the other, the specifics
 * — a short list in a card, the line worth quoting, or a picture where one
 * says it faster. Sides alternate down the page (`flip`), so a long page
 * reads as a rhythm rather than a document. A feature added in the Oct 2026
 * product update wears a "New" pill.
 */
export function FeatureSection({
  id,
  index,
  title,
  body,
  points,
  quote,
  newLabel,
  aside,
  footer,
  flip = false,
}: {
  id: string
  index: number
  title: string
  body: string
  points?: string[]
  quote?: string
  /** the translated "New" — present only on a new feature */
  newLabel?: string
  aside?: React.ReactNode
  /** under the body: a link onward, for a section that points elsewhere */
  footer?: React.ReactNode
  flip?: boolean
}) {
  const detail =
    aside ??
    (points?.length || quote ? (
      <div className="glass rounded-3xl p-6 sm:p-8">
        {points && points.length > 0 ? (
          <ul className="grid gap-3.5">
            {points.map((point) => (
              <li key={point} className="flex items-start gap-3 text-sm leading-relaxed sm:text-base">
                <CheckIcon aria-hidden="true" className="text-sage mt-1 size-4 shrink-0" strokeWidth={2.5} />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {quote ? (
          <blockquote
            className={cn(
              "font-heading text-lg leading-relaxed font-light text-balance sm:text-xl",
              points?.length && "border-border/70 mt-6 border-t pt-6"
            )}
          >
            {quote}
          </blockquote>
        ) : null}
      </div>
    ) : null)

  const text = (
    <div className="min-w-0">
      <p className="text-eyebrow text-lumen flex items-center gap-3">
        {String(index).padStart(2, "0")}
        {newLabel ? (
          <span className="bg-sage/15 text-sage rounded-full px-2.5 py-0.5 text-[0.7rem] font-medium tracking-normal normal-case">
            {newLabel}
          </span>
        ) : null}
      </p>
      <h2 className="text-h2 mt-3 text-balance">{title}</h2>
      <p className="text-muted-foreground mt-5 max-w-xl text-base leading-relaxed sm:text-lg">{body}</p>
      {/* with a picture beside it, the quote stays with the words */}
      {aside && quote ? (
        <blockquote className="border-lumen/40 font-heading mt-7 max-w-xl border-s-2 ps-5 text-lg leading-relaxed font-light text-balance sm:text-xl">
          {quote}
        </blockquote>
      ) : null}
      {footer ? <div className="mt-6">{footer}</div> : null}
    </div>
  )

  return (
    <section id={id} className="scroll-mt-24">
      <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
        <Reveal>
          {detail ? (
            <div
              className={cn(
                "grid items-center gap-8 lg:grid-cols-2 lg:gap-16",
                flip && "lg:[&>*:first-child]:order-2"
              )}
            >
              {text}
              <div className="min-w-0">{detail}</div>
            </div>
          ) : (
            text
          )}
        </Reveal>
      </div>
    </section>
  )
}
