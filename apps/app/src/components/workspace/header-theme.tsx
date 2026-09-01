import { ThemeToggle } from "@/components/theme/theme-toggle"
import { resolveThemeChoice } from "@/lib/theme-preference"
import { cn } from "@/lib/utils"

import { HEADER_CIRCLE, HEADER_GLYPH } from "./rail-metrics"

/**
 * THE LIGHT/DARK TOGGLE, back in the header where a person looks for it.
 *
 * This is a SKIN, not a second toggle. The component inside is the one the
 * marketing site uses — the sun's rays shrink and rotate away, the disc swells
 * and a mask carves it into a crescent, and the page floods to the new palette
 * in a circle expanding from this button (View Transitions, with flushSync so
 * the swap lands inside the transition). It was already in the app, driving the
 * login screen, the two-factor screen and the portal header; the workspace
 * re-skin had simply stopped rendering it. Nothing was rewritten — the toggle
 * gained a `className` slot so it can wear the header's 70px white circle and a
 * 36px glyph beside Create and Notifications instead of the 32px ghost icon the
 * auth screens want.
 *
 * Everything that made it correct is unchanged and still its own: the theme is
 * persisted per user in users.theme through persistTheme (0030), with the cookie
 * as the mirror for anyone with no users row; prefers-reduced-motion skips the
 * View Transition and swaps instantly; the icon's own morph is suppressed on the
 * first frame so a "system" choice adopting the real palette does not animate.
 *
 * It is BINARY light↔dark, which is what a one-press control can honestly be.
 * The three-way choice including "System" stays in the user menu at the foot of
 * the rail — the toggle cannot express it, and taking it away would leave no way
 * back to following the machine.
 *
 * The theme is resolved here rather than threaded through the layout, so the
 * first painted frame of the icon is already the right one for an explicit
 * choice. resolveThemeChoice is request-cached, so this costs nothing.
 */
export const HeaderThemeToggle = async () => {
  const theme = await resolveThemeChoice()

  return (
    <ThemeToggle
      initialTheme={theme}
      tooltip
      tooltipSide="bottom"
      glyphClassName={HEADER_GLYPH}
      className={cn(
        HEADER_CIRCLE,
        "flex cursor-pointer items-center justify-center rounded-full bg-card text-foreground",
        "transition-colors duration-150 motion-reduce:transition-none",
        "hover:bg-brand-wash hover:text-brand-ink",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
      )}
    />
  )
}
