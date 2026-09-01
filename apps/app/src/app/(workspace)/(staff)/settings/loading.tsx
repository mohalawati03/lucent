import { SettingsCardsSkeleton } from "@/components/shared/route-skeletons"

/**
 * Any settings tab mid-load (notes 54/68). This boundary sits INSIDE the
 * settings layout, so the real page header and the real tab strip are already
 * on screen while it pulses — the founder's "tabs + card" with the tabs live
 * and clickable rather than grey — and one file covers every tab below the
 * strip: team, payee, notifications, security and the owner pages all resolve
 * into card stacks, and the shared neutral pair of cards is the shape they
 * agree on.
 *
 * Before this file the segment fell through to the workspace root's fallback,
 * and a DASHBOARD — stat cards, charts — flashed where a settings card was
 * about to be. That mismatch is the one the founder named.
 *
 * IT STAYS NEUTRAL AFTER THE TEAM MERGE (founder, this round). The team tab now
 * resolves to the invite form, the invitations card and ONE team card where it
 * used to end in two, so the question was whether this boundary should shed a
 * card with it. It should not, and it never drew that pair: the two planes below
 * are a generic form card and a generic companion, the same stand-in the payee,
 * notifications, security, branding, numbering and organisation tabs — and the
 * profile page — all resolve into. A shape cut to the team card's new furniture
 * would be right on one tab and a lie on eight.
 */
export default function Loading() {
  return <SettingsCardsSkeleton />
}
