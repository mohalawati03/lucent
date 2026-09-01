/**
 * How a page opens.
 *
 * Every page's first section wears this, so the interior pages open the way
 * the home page does. Three things are going on:
 *
 * -mt-16 / pt-16 — the sticky header is 64px tall and carries no background
 * at the top of a page, so the section starts UNDERNEATH it and the silk runs
 * behind the bar unbroken. The padding hands those 64px straight back to the
 * content box, and the min-height carries the matching +4rem, so nothing
 * inside moves by a pixel for the trick.
 *
 * min-h — the silk needs room. Squeezed into a py-24 band the same shader
 * reads as a busy texture instead of weather, which is what made the interior
 * heroes feel small and packed beside the home page's. Home takes 94svh
 * because it IS the first impression; the interior pages take 64 so the
 * content below them still shows above the fold.
 *
 * *:w-full — the one that is not obvious, and the one that bit. `flex` is what
 * centres the content in that new height, but it also makes every direct
 * child a FLEX ITEM, and a flex item sizes to its content unless told
 * otherwise. Where the hero's content sits directly in the section that costs
 * nothing, because the content box already carries w-full. Where it is
 * wrapped first — a ParallaxLayer on the Platform hero, Section's own drift
 * wrapper on the contact page — the wrapper is the flex item, it has no width
 * of its own, and it collapsed to the measure of the longest line and parked
 * itself at the inline start. Both pages read as left-aligned heroes. Making
 * every direct child full width hands the centring back to the `mx-auto` the
 * content boxes already have. The absolutely positioned silk layers are
 * unaffected: they are already pinned inset-x-0.
 */
export const HERO_SHELL =
  "-mt-16 flex min-h-[calc(64svh+4rem)] items-center pt-16 *:w-full"

/**
 * One size of light for every page. The silk's glow geometry used to scale
 * with whichever box carried it, so the 64svh interior heroes drew the same
 * ribbons a third smaller than the home page's — the founder read them as
 * lesser heroes. These three numbers describe the HOME hero's silk canvas
 * (the 94svh opening, the 4rem handed back under the header, and the
 * -inset-y-[18%] overdraw every hero wraps its veil in), and SilkVeil pins
 * its geometry to that one reference — so the light is the same size on
 * every page, and a shorter hero is simply a shorter window onto it.
 */
export const HERO_LIGHT_REFERENCE = {
  /** the home hero's min-height, as a fraction of the viewport */
  minHeightViewportFraction: 0.94,
  /** the 4rem the sticky header hands back (px, at the fixed 16px root) */
  headerPx: 64,
  /** the -inset-y-[18%] seam-proofing wrapper: 1 + 2 × 0.18 */
  overdraw: 1.36,
} as const
