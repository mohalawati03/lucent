import { cn } from "@/lib/utils"

export type Field = {
  label: string
  value: React.ReactNode
  /** Money, dates and ID numbers align on tabular figures (§12). */
  numeric?: boolean
  /**
   * Isolate the value as a left-to-right run (§5). A phone like "+968 9635 2059"
   * has its groups reordered by the surrounding RTL context otherwise; bidi
   * isolation fixes the internal order without disturbing the field's alignment.
   */
  ltr?: boolean
  /** A withheld or absent value reads muted rather than as data. */
  muted?: boolean
}

/**
 * A dense definition list for a detail page. Two columns on anything wider than
 * a phone; labels sit above values so an Arabic and an English field line up the
 * same way without a per-direction override.
 */
export const FieldList = ({
  fields,
  className,
}: {
  fields: Field[]
  className?: string
}) => (
  <dl className={cn("grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2", className)}>
    {fields.map((field, index) => (
      <div key={`${field.label}-${index}`} className="flex flex-col gap-0.5">
        {/* The founder design labels a field with QUIET SENTENCE CASE, not the
            retired skin tracked-uppercase: a record page prints its header
            facts that way, and two label styles on one screen read as two
            different products. Still the 15px body floor. */}
        <dt className="text-2xs text-tertiary-foreground">{field.label}</dt>
        <dd
          className={cn(
            "text-sm break-words",
            field.numeric && "numeric",
            field.muted && "text-muted-foreground"
          )}
        >
          {field.ltr ? <bdi dir="ltr">{field.value}</bdi> : field.value}
        </dd>
      </div>
    ))}
  </dl>
)
