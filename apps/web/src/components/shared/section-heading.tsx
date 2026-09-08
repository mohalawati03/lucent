import { LedgerRule } from "@/components/shared/ledger-rule"
import { cn } from "@/lib/utils"

/**
 * Eyebrow + heading + lede, with the short silver rule beneath the eyebrow —
 * the standard opening of every section. Center-aligned by default;
 * `align="start"` for split layouts.
 *
 * The block closes on the LEDGER RULE: the hairline that starts 1rem in from
 * the section's inline-start edge and runs flush to its end. It is the site's
 * shape signature, shared with the workspace app, and it is what separates a
 * section's heading from the work below it. Pass `ledger={false}` where a
 * heading sits inside a surface that already carries its own edge.
 *
 * `title` takes a node, not just a string, so a headline can carry the serif
 * italic accent (`t.rich(..., { accent })`) as one translatable sentence.
 */
export function SectionHeading({
  eyebrow,
  title,
  lede,
  align = "center",
  as: Heading = "h2",
  ledger = true,
  className,
  titleClassName,
}: {
  eyebrow?: string
  title: React.ReactNode
  lede?: string
  align?: "center" | "start"
  as?: "h1" | "h2"
  ledger?: boolean
  className?: string
  titleClassName?: string
}) {
  const centered = align === "center"

  return (
    <div className={cn(centered ? "text-center" : "text-start", className)}>
      {eyebrow ? (
        <div>
          <p className="text-eyebrow text-lumen">{eyebrow}</p>
          <hr
            className={cn("rule-shimmer rule-shimmer-animate mt-3 w-16", centered && "mx-auto")}
            aria-hidden="true"
          />
        </div>
      ) : null}
      <Heading
        className={cn(Heading === "h1" ? "text-h1" : "text-h2", eyebrow && "mt-6", titleClassName)}
      >
        {title}
      </Heading>
      {lede ? (
        <p
          className={cn(
            "text-lede text-muted-foreground mt-4 max-w-2xl text-balance",
            centered && "mx-auto"
          )}
        >
          {lede}
        </p>
      ) : null}
      {ledger ? <LedgerRule className="mt-10" /> : null}
    </div>
  )
}
