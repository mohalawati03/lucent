/**
 * The default theme: the colours used when an organisation has not picked its
 * own yet (§6), and for a request that resolves no organisation at all.
 *
 * This is the only definition. Host resolution substitutes these for a null
 * colour on the organisations row, contrast.ts derives every readable tone
 * around them, and the root layout writes the result onto <html> on every
 * request, so globals.css deliberately carries no copy. Three hand-kept
 * copies had already drifted into three different pairs of colours.
 *
 * DEEP BLUE IS LUCENT'S OWN COLOUR, AND IT IS STILL ONLY A DEFAULT (ruling 2).
 * It is the value every new office starts with and the one the founder's brand
 * identity is built from — the primary button, the rail, the active navigation,
 * the logo. It is NOT fixed: a maroon-branded office gets a maroon rail and
 * maroon buttons, because nothing in the interface may spell #111E2C. Anything
 * branded reads --primary / --brand-ink / --rail, and those resolve from
 * whatever the office chose. That is exactly why the hex lives here, one step
 * away from every component, rather than in globals.css.
 *
 * STELLAR BLUE is Deep Blue's companion in the same identity — the tone the
 * brief gives to secondary buttons, icons, links and dividers. contrast.ts
 * darkens it by a hair on its way to becoming a fill, because #70889E measures
 * 2.96:1 on Pearl Beige and a control has to clear 3.
 */
export const LUCENT_PRIMARY = "#111E2C"
export const LUCENT_ACCENT = "#70889E"
