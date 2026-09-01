"use client"

import * as React from "react"
import { Direction } from "radix-ui"
import { useTranslations } from "next-intl"
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

import { undoToast as baseUndoToast } from "@/lib/undo-toast"

/**
 * THE TOAST — and the app's destructive pattern, which is UNDO, NOT CONFIRM (§10).
 *
 * A destructive or bulk action commits at once and a toast offers Undo for ten
 * seconds. There is no "are you sure?": the confident user resents it and the
 * nervous one clicks through it anyway, and neither of them gets their data back.
 * That makes this file load-bearing rather than decorative — the toast IS the
 * safety net, so it has to be legible, reachable and unmistakable. Hence:
 *
 *   - 15px type, the body floor. Sonner ships a 13px toast and a 12px action
 *     button, which is the smallest text in the product sitting on the one control
 *     that undoes a deletion.
 *   - The Undo button is a REAL button — 32px, the client's brand fill, 44px on a
 *     coarse pointer — not a 24px text link at the far edge.
 *   - Ten seconds, from the shared `lib/undo-toast.ts` helper, so every reversible
 *     action in the workspace offers the same window.
 *
 * WHY SO MANY `!` UTILITIES. Sonner injects its own stylesheet at runtime, unlayered
 * and at `[data-sonner-toast][data-styled] [data-button]` specificity; Tailwind's
 * utilities are layered and lose to it on principle rather than by accident. The
 * important flag is the honest way to say "our token wins" — the alternative is
 * `unstyled`, which also throws away sonner's layout, positioning and stacking.
 *
 * COLOUR. `richColors` stays OFF: every toast is the quiet popover surface, and the
 * only colour is the ICON — which is also a distinct SHAPE per state (tick, circle,
 * triangle, octagon), so a colour-blind reader is told which is which by the glyph
 * (§ never colour alone). The status hues are the fixed semantic four, never the
 * client's brand: a red-branded office still needs red to mean bounced.
 *
 * DIRECTION. Sonner's `position` is physical, so it is chosen from the Radix
 * direction context: bottom-right in English, bottom-LEFT in Arabic. A toast that
 * appeared on the far side from the reading edge was the last piece of chrome in
 * the app that had not been mirrored.
 */

/** The type-coloured icon. `group/toast` is set on the toast below. */
const iconToneClass = [
  "group-data-[type=success]/toast:text-cleared",
  "group-data-[type=error]/toast:text-bounced",
  "group-data-[type=warning]/toast:text-overdue",
  "group-data-[type=info]/toast:text-ice",
  "group-data-[type=loading]/toast:text-muted-foreground",
].join(" ")

const Toaster = ({ theme = "system", ...props }: ToasterProps) => {
  const t = useTranslations("ui.overlay")
  const dir = Direction.useDirection()

  /* The default Undo label, published for `undoToast(message, onUndo)` — a
     helper that has to be callable from any event handler, including ones far
     outside a component, where next-intl's hooks cannot reach. The Toaster is
     mounted once in the root layout, inside NextIntlClientProvider, so by the
     time any action can fire the label is already the reader's own. */
  React.useEffect(() => {
    undoLabel = t("undo")
  }, [t])

  return (
    <Sonner
      theme={theme}
      dir={dir}
      position={dir === "rtl" ? "bottom-left" : "bottom-right"}
      /* The app's own font — sonner hardcodes a system stack, which in the
         Arabic workspace meant every toast fell out of Plex Arabic. */
      className="toaster group font-sans!"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            "group/toast font-sans! items-start! gap-3! rounded-lg! border! border-border! bg-popover! p-4! text-sm! text-popover-foreground! shadow-md!",
          icon: `mt-0.5! ${iconToneClass}`,
          content: "gap-1!",
          title: "text-sm! font-medium! text-foreground!",
          /* Sonner hardcodes #3f3f3f here, which is a cool grey on a warm page
             and near-invisible on a dark one. */
          description: "text-sm! text-muted-foreground!",
          /* The Undo affordance. Deliberately the primary button: it is the whole
             point of the toast, and a person reaching for it has ten seconds. */
          actionButton:
            "h-8! shrink-0! rounded-md! bg-primary! px-3! text-sm! font-medium! text-primary-foreground! pointer-coarse:h-11! pointer-coarse:px-4!",
          cancelButton:
            "h-8! shrink-0! rounded-md! border! border-border! bg-card! px-3! text-sm! font-medium! text-foreground! pointer-coarse:h-11! pointer-coarse:px-4!",
          closeButton:
            "border-border! bg-popover! text-muted-foreground! hover:text-foreground!",
        },
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

/**
 * The reader's word for Undo, in their language, published by the mounted Toaster.
 * "Undo" is the fallback for the impossible case of a toast firing before the root
 * layout's Toaster has ever run an effect.
 */
let undoLabel = "Undo"

/**
 * THE undo toast (§10). `undoToast(message, onUndo)` — that short, because every
 * destructive path in the app should reach for it without ceremony, and a helper
 * that needs three lines of options gets copy-pasted into four slightly different
 * versions instead.
 *
 * The message is the caller's, already translated ("Tenant deleted"); the Undo
 * label comes from the toaster above unless overridden; the ten-second window and
 * the action wiring come from `lib/undo-toast.ts`, which is the single definition
 * of what an undo window is. Callers that already pass an explicit label keep
 * using that helper directly — this is the same toast with fewer words.
 */
export const undoToast = (
  message: string,
  onUndo: () => void,
  options?: { undoLabel?: string; duration?: number }
) =>
  baseUndoToast({
    message,
    undoLabel: options?.undoLabel ?? undoLabel,
    onUndo,
    duration: options?.duration,
  })

export { Toaster }
