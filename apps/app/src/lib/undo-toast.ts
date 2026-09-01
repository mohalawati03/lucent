import { toast } from "sonner"

/**
 * The generalised undo-not-confirm toast (§8.16). A destructive or otherwise
 * reversible action commits at once, then a toast offers Undo for a wide window
 * rather than an "are you sure?" that the confident user resents and the nervous
 * one clicks through anyway. Callers pass already-translated strings, so this
 * stays free of next-intl and can be called from any client action or event
 * handler, not only from inside a component.
 *
 * The primitive itself is Sonner's `toast`; this only fixes the two things every
 * undo toast must agree on — a 10s window (Sonner's 4s default is too short to
 * reach for) and the action wiring — so callers cannot each reinvent them.
 */
export type UndoToastOptions = {
  /** What just happened, e.g. "Tenant deleted". */
  message: string
  /** The Undo affordance label, e.g. "Undo". */
  undoLabel: string
  /** Runs when the person reaches for Undo. */
  onUndo: () => void
  /** How long the window stays open, ms. Defaults to 10s. */
  duration?: number
}

export const undoToast = ({
  message,
  undoLabel,
  onUndo,
  duration = 10_000,
}: UndoToastOptions) =>
  toast.success(message, {
    duration,
    action: { label: undoLabel, onClick: onUndo },
  })
