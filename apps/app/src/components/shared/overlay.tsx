import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

/**
 * The shared positioning system for every modal surface (responsive phase 2).
 * Each dialog in the app carried its own hand-written class string; these
 * exports are that string, written once, with the phone behaviour added:
 *
 * - below sm a dialog is near-fullscreen — pinned a small margin in from the
 *   viewport edges, growing downward to at most the small viewport height, its
 *   body scrolling inside — so a long form is never a tiny centred box with
 *   the keyboard over it;
 * - from sm up it is the exact centred card the app has today (same width,
 *   same 90vh cap), so nothing changes on a laptop;
 * - `inset-x-*` compiles to the logical `inset-inline` in Tailwind v4, so the
 *   margins mirror in RTL by construction.
 *
 * ── STAGE 3 (P3) ─────────────────────────────────────────────────────────────
 * These are still plain class strings, and they still work exactly as they did,
 * because four call sites paste them into their own Radix roots (the bounce
 * dialog, quick-add, the help overlay, the command palette). Nothing below has
 * changed shape; `dialogContentVariants()` called bare emits the same classes it
 * always did.
 *
 * What changed is that they are no longer the whole story. `ui/modal.tsx` and
 * `ui/drawer.tsx` are real components built ON TOP of these strings — focus
 * trap, Escape, focus return, scroll lock, a titled header with the ledger rule
 * under it, a scrolling body and a footer — and new code should reach for those.
 * A call site adopting the component is a rewrite of its Radix wiring; a call
 * site that only wants the geometry keeps importing from here. Both spellings
 * therefore agree on the geometry by construction rather than by memory.
 */

/** The scrim behind any modal surface. Glass, place 2 of 3 (§ the permitted
 *  three: the sticky top bar, this, and a popover surface). A 40% black scrim
 *  with a single pixel of blur — enough to separate the surface from the page
 *  without softening the figures behind it. */
export const overlayScrimClass =
  "fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px]"

/**
 * The modal surface itself. `size` is the desktop max-width; phones ignore it
 * and take the near-fullscreen layout.
 *
 * `scroll` says WHO scrolls when the content is taller than the surface:
 *
 * - `surface` (the default, and what every existing call site gets) scrolls the
 *   whole card, header and footer with it;
 * - `inner` hands the scrolling to a child, which is what `<Modal>` and
 *   `<Drawer>` do so a long form keeps its title band and its Save row pinned
 *   while only the fields move.
 */
export const dialogContentVariants = cva(
  [
    // Phone: pinned near-fullscreen, own scrolling, safe margin all round.
    "fixed inset-x-2 top-2 z-50 flex max-h-[calc(100svh-1rem)] flex-col gap-4",
    "rounded-lg border border-border bg-card p-4 shadow-xl",
    // sm+: the centred card every dialog already is on desktop.
    "sm:inset-x-0 sm:top-1/2 sm:mx-auto sm:w-[calc(100%-2rem)] sm:-translate-y-1/2 sm:max-h-[90vh] sm:p-5",
  ].join(" "),
  {
    variants: {
      size: {
        sm: "sm:max-w-md",
        default: "sm:max-w-lg",
        lg: "sm:max-w-2xl",
      },
      scroll: {
        surface: "overflow-y-auto overscroll-contain",
        inner: "overflow-hidden",
      },
    },
    defaultVariants: { size: "default", scroll: "surface" },
  }
)

export type DialogContentVariants = VariantProps<typeof dialogContentVariants>

/**
 * Viewport clamping for non-modal floating surfaces (dropdown menus, the
 * notification panel, filter popovers): never wider than the viewport minus a
 * margin, never taller than it can scroll, and panning inside never scrolls
 * the page behind it. Composes with whatever width/position the caller sets —
 * the max-* only bite when the viewport is smaller than the surface.
 */
export const popoverClampClass =
  "max-w-[calc(100vw-1rem)] max-h-[min(70svh,28rem)] overflow-y-auto overscroll-contain"

/**
 * The popover/dropdown SURFACE, shared by every floating menu (§ glass, place 3
 * of 3). Written here rather than in `ui/dropdown.tsx` because the select panel,
 * the combobox, the filter popovers and the notification panel all wear it too,
 * and a menu that drifted a shade away from the select beside it is exactly the
 * kind of thing nobody notices and everybody feels.
 *
 * 95% of the popover token with a blur behind it: at that opacity the page
 * beneath is a suggestion of depth and nothing more, which matters because a row
 * inside can carry a NUMBER, and a figure a reader has to be certain of never
 * sits on a transparency.
 */
export const popoverSurfaceClass =
  "no-print z-50 rounded-lg border border-border bg-popover/95 p-1 text-popover-foreground shadow-md backdrop-blur-md"

/**
 * The enter/exit motion every overlay surface shares: a settle, not a journey,
 * inside the 150-250ms band the brief allows for menus, modals and drawers
 * (§ motion is almost absent). The utilities are defined in interaction.css and
 * the global reduced-motion kill-switch zeroes them; `motion-reduce:animate-none`
 * removes even the 0.01ms flash.
 */
export const overlayMotionClass =
  "duration-200 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 motion-reduce:animate-none"

/**
 * THE FULL POPOVER MOTION — both directions, for every floating MENU surface.
 *
 * The founder's report was exact: menus animate on open and vanish instantly on
 * close. The cause is that the exit was only ever half-written. Two strings
 * dress these panels — `overlayMotionClass` above and `CONTROL_PANEL` in
 * ui/control.ts — and between them a surface got `animate-in fade-in-0
 * zoom-in-95` on the way in but only `animate-out fade-out-0` on the way out.
 * `zoom-out-95` was nowhere, so a menu faded without ever shrinking back to the
 * shape it grew from, and against a busy page a bare 150ms fade reads as a cut.
 *
 * This is that pair written whole, in one place: fade AND zoom, in both
 * directions. Every menu, select panel and filter popover this team owns
 * composes it AFTER its surface dress, so the exit can no longer be lost to
 * whichever half of the skin a call site happened to import.
 *
 * It is deliberately NOT folded into `overlayMotionClass`: that string also
 * dresses the modal scrim and the drawer, and a sheet that arrives from an edge
 * must not also scale. Those two keep the fade-only pair above.
 *
 * `motion-reduce:animate-none` removes even the 0.01ms flash the global
 * reduced-motion kill-switch leaves behind.
 */
export const popoverMotionClass =
  "duration-200 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 motion-reduce:animate-none"

/**
 * How long `animate-out` actually runs on these panels.
 *
 * interaction.css writes it as `lucent-exit var(--tw-duration, 150ms)` — 150ms
 * is the FALLBACK, taken only by a surface that sets no duration. Every panel
 * this hook holds open composes `popoverMotionClass`, whose first utility is
 * `duration-200`, and in Tailwind v4 that is what fills --tw-duration. So the
 * exit is 200ms, and unmounting at 150 chopped the last quarter of the fade and
 * the zoom off — the panel still disappeared mid-animation, which is the very
 * complaint the hook was written to answer.
 */
const EXIT_MS = 200

/**
 * True when the OS has asked for stillness. Read at the MOMENT a panel closes
 * rather than once at mount, so a reader who changes the setting mid-session is
 * honoured by the very next menu. Guarded for the server, where nothing is ever
 * mid-close.
 */
const prefersStillness = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true

/**
 * KEEPING A HAND-ROLLED PANEL ALIVE LONG ENOUGH TO LEAVE.
 *
 * Radix surfaces get this free — Presence holds a closing node in the tree
 * until its animation ends — but three panels in this workspace are plain
 * `{open && <div/>}` conditionals: the PDF options popover, the notification
 * centre and the scope selector. The instant `open` went false the node was
 * gone, so `data-[state=closed]:animate-out` had nothing left to paint. That is
 * the literal vanishing the founder pointed at on the Print/Save PDF menu.
 *
 * This is Presence's contract in a dozen lines: the panel stays MOUNTED for one
 * exit, wearing `data-state="closed"` so the same class pair that played it in
 * plays it out, and unmounts once the animation is done.
 *
 * WHY THE FLIP IS HANDLED IN RENDER AND NOT IN AN EFFECT. The frame that first
 * sees `open` go false is the frame that must ALREADY be painting the exit; an
 * effect runs after that paint, so deciding there costs a frame in which the
 * panel is neither open nor animating — a flicker, and the cascading-render
 * pattern the hooks lint rightly refuses. So this uses React's documented
 * "adjust state when a prop changes" form: compare against the previous value
 * during render, and the re-render lands before anything reaches the screen.
 * The only state the effect writes is written by the TIMER, which is a callback
 * from an external system and exactly what effects are for.
 *
 * Why a timer rather than an `animationend` listener: the panel both animates
 * and CONTAINS animated things, and `animationend` bubbles, so a child settling
 * would cut the exit short. The duration is a constant this file and the CSS
 * share, not a guess.
 *
 * REDUCED MOTION IS NOT A DELAY. When the OS asks for stillness there is no
 * animation to wait for, so the exit is never armed and the node goes in the
 * same render; waiting out 150ms there would leave a dead panel on the page.
 */
export const useOverlayExit = (open: boolean) => {
  const [wasOpen, setWasOpen] = React.useState(open)
  /** True only while a CLOSED panel is still playing its exit. */
  const [exiting, setExiting] = React.useState(false)

  if (wasOpen !== open) {
    setWasOpen(open)
    // Opening: there is nothing to play out, and any exit still in flight is
    // cancelled. Closing: hold the node for one exit, unless the OS asked for
    // stillness, in which case there is no animation to hold it for.
    setExiting(!open && !prefersStillness())
  }

  React.useEffect(() => {
    if (!exiting) return
    const timer = window.setTimeout(() => setExiting(false), EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [exiting])

  return {
    /** Render the panel while this is true, rather than while `open` is. */
    mounted: open || exiting,
    /** Stamp it on the panel: the animate-in/out variants key off this. */
    state: open ? ("open" as const) : ("closed" as const),
    /** A panel on its way out must not swallow the click that reopens it. */
    closing: exiting,
  }
}
