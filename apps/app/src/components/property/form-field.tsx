import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

/**
 * One labelled field with an inline error, shared by the building and unit
 * forms in this domain. A domain primitive, not part of the shared UI kit: it
 * assumes the workspace form layout (a dense stack, error beneath the control)
 * rather than trying to serve every caller.
 *
 * The error is a real message the field renders in place and announces; the
 * control it wraps carries aria-invalid so the association is not by colour
 * alone (§12, visible focus, keyboard-reachable, nothing hue-only).
 *
 * ── the required mark is quiet at rest ──────────────────────────────────────
 * A mandatory field the reader has not touched is not a problem yet, so its
 * mark must not be painted as one: a red asterisk on a pristine form accuses
 * the reader of a mistake nobody has made (founder note 24 — "I still haven't
 * clicked save"). The mark rests in the same quiet grey the field furniture
 * around it uses and takes the destructive ink only while the field actually
 * carries a message — which the validation hook raises only after a blur left
 * an invalid value behind, or after a save was refused. That is also why this
 * draws its own span instead of passing `required` through to Label: the kit's
 * mark is unconditionally red, and here the colour must follow the field's
 * error state. The word "required" reaches assistive tech from the control's
 * own aria-required, never from this decoration.
 */
export const FormField = ({
  id,
  label,
  error,
  hint,
  required,
  className,
  children,
}: {
  id: string
  label: string
  error?: string
  hint?: string
  required?: boolean
  className?: string
  children: React.ReactNode
}) => (
  <div className={cn("flex flex-col gap-1.5", className)}>
    <Label htmlFor={id}>
      {label}
      {required && (
        /* -ms-1 pulls the mark back off the Label's flex gap so it sits
           against the word rather than a full 8px away from it, in both
           directions — the same optical correction label.tsx applies to its
           own mark. */
        <span
          className={cn("-ms-1", error ? "text-destructive-ink" : "text-tertiary-foreground")}
          aria-hidden
        >
          *
        </span>
      )}
    </Label>
    {children}
    {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
    {error && (
      <p id={`${id}-error`} role="alert" className="text-xs text-destructive-ink">
        {error}
      </p>
    )}
  </div>
)
