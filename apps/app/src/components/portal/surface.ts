/**
 * The portal's restatement of the product surface (founder note 77: the portal
 * was capable but plain — dress it like the product). Two strings only, and
 * everything structural keeps importing the real primitives (ui/card,
 * ui/control): a portal list row is an <li> in a server list, not a <Card>
 * mount, and the one thing it must never do is invent a second dress. This is
 * ui/card's exact plane — white, borderless and flat (founder, shadow sweep:
 * no shadows anywhere but the sidebar) — spelled once for the rows that
 * cannot take the component.
 */
export const PORTAL_CARD =
  "rounded-lg bg-card text-card-foreground"

/* PORTAL_SECTION_LABEL WAS HERE, and it is deliberately gone.
 *
 * It was the 12px uppercase whisper a portal list used to stand under, and it
 * belonged to the band shell: when the portal had no chrome of its own, a list
 * needed something quiet to name it. Inside the office's canvas the portals
 * head their sections with the SAME line every card in the workspace is headed
 * with — `text-lg font-medium text-foreground`, which is literally
 * shared/record-card.tsx's own title and the dashboard card's — so all ten
 * headings across the two portals now read in the product's voice and this
 * string had no call sites left. Deleting it rather than leaving it exported is
 * the point: an unused dress is an invitation to re-adopt it, and owner/page.tsx
 * states the rule it would break ("no section rules, no uppercase whispers").
 */

/**
 * THE PORTAL'S READING MEASURE, now that the portals wear the office's shell.
 *
 * The old band shell put `max-w-3xl` on its own <main> and every portal page
 * was written to that width: single column, mobile-first, a list of a few rows
 * and a card or two. The workspace canvas is far wider, and stretching a
 * three-item list across 1440px is not "matching the workspace" — it is losing
 * the one thing the portal already had right. So the measure survives the move
 * and is centred in the canvas instead, and it lives HERE rather than inline in
 * the layout so a page that needs to break out (a wide table, a chart) can say
 * so against a named thing rather than guessing the number.
 *
 * The two lg classes are the shell's height chain, unbroken: <main> is the
 * scroller and hands a definite height down, this box passes it on, and
 * (portals)/template.tsx passes it to the page — the same three links the staff
 * shell has. A page taller than the region simply overflows and the scroller
 * scrolls it, which is the safety valve, not a failure.
 */
export const PORTAL_MEASURE = "mx-auto w-full max-w-3xl lg:h-full lg:min-h-0"
