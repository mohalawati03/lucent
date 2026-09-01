import { getTranslations } from "next-intl/server"

import { Avatar } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

export type TreeMember = {
  id: string
  name: string
  email: string
  avatarUrl: string | null
  isActive: boolean
  /** The property rung this person stands on, or null if they hold none. */
  role: "owner" | "manager" | "staff" | null
  /** Every product role they hold, so a colleague on a second product is not
   *  drawn as if property were their whole job. */
  products: { product: string; role: "owner" | "manager" | "staff" }[]
}

const TIERS = ["owner", "manager", "staff"] as const
type Tier = (typeof TIERS)[number]

/**
 * The office as a SECTIONED MEMBER LIST (founder note 40, fourth pass — the
 * clean industry pattern: a quiet section heading, then rows of avatar, name
 * and one quiet role caption, in a responsive two-column grid with generous
 * whitespace). Owner first, then Managers, then Staff: the ORDER is the real
 * information, exactly as the third pass established, and nothing pretends to
 * be an organogram.
 *
 * WHAT LEFT IN THIS PASS, by the founder's word (note 40):
 *   - the "Buildings (N)" group and its chips — the drawing was honest (no
 *     manager→building assignment exists in the schema) but the founder asked
 *     for the chips to go, and the truth they carried was a caveat, not a
 *     fact about any member;
 *   - the COUNTS in the section headings — "Managers (2)" made the display
 *     read as an inventory; the heading names the rung and the rows under it
 *     are their own count.
 *
 * A row stays minimalist on purpose — an avatar chip, the name, and one quiet
 * role-and-scope caption — because the roster directly below carries the
 * email, the role menu and the actions; this list's whole job is WHO, in
 * ORDER. Rows tile two-up from `sm` so thirty people read as a compact
 * directory instead of a long single file, and collapse to one column on a
 * phone.
 *
 * RTL is free: rows are plain flex children in a grid of logical insets, so
 * Arabic mirrors with no direction branch and no override.
 *
 * The list draws whichever people it is handed. The team page narrows and
 * orders that set from its filter chips, so an empty list is a real answer
 * ("nobody matches") and says so, rather than rendering as a blank space the
 * reader mistakes for a broken page.
 */
export const OrgTree = async ({
  members,
  viewerId,
}: {
  members: TreeMember[]
  viewerId: string
}) => {
  const t = await getTranslations("property.settings.team")
  const tRoles = await getTranslations("roles")
  const tProducts = await getTranslations("products")

  const byTier = (tier: Tier) => members.filter((m) => m.role === tier)
  // A colleague who has accepted an invitation but holds no role row yet is
  // real, is on the roster, and belongs on the list — as unplaced, which is
  // the truth and is also the prompt to place them.
  const unplaced = members.filter((m) => m.role === null)

  const tiers: { tier: Tier; people: TreeMember[] }[] = TIERS.map((tier) => ({
    tier,
    people: byTier(tier),
  })).filter((group) => group.people.length > 0)

  if (members.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("noMatches")}</p>
  }

  const row = (person: TreeMember) => (
    <li key={person.id}>
      <div
        className={cn(
          "flex min-w-0 items-center gap-3 rounded-lg px-2.5 py-2",
          // Your own row, marked by the brand wash rather than by a word: the
          // one row a reader is looking for is their own.
          person.id === viewerId && "bg-brand-wash/50",
          // A deactivated colleague stays on the list (their history is still
          // in the audit trail) but reads as switched off rather than a peer.
          !person.isActive && "opacity-60"
        )}
      >
        {/* No tint passed: ui/avatar.tsx paints the one fallback on its own
            plate, so the chart, the list beneath it and the rail foot cannot
            drift into three different-coloured people. */}
        <Avatar
          src={person.avatarUrl}
          name={person.name}
          size="sm"
        />
        <div className="flex min-w-0 flex-1 flex-col">
          {/* The "you" marker out of the truncating name line and onto its own
              baseline item (note 29b), so it keeps its room on a long name. */}
          <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span className="min-w-0 truncate text-sm font-medium">{person.name}</span>
            {person.id === viewerId && (
              <span className="shrink-0 text-xs text-tertiary-foreground">
                {t("you")}
              </span>
            )}
          </p>
          {/* The quiet line: the rung and its scope, not the last sighting —
              the roster below still tells you when they were last here. */}
          <p className="truncate text-xs text-muted-foreground">
            {t(`scope.${person.role ?? "unplaced"}`)}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
          {/* Only the facts the scope line cannot carry: authority on a second
              product, and a switched-off account. */}
          {person.products.length > 1 &&
            person.products.map((entry) => (
              <Badge key={`${entry.product}-${entry.role}`} variant="outline">
                {tProducts(entry.product)} · {tRoles(entry.role)}
              </Badge>
            ))}
          {!person.isActive && <Badge variant="outline">{t("inactive")}</Badge>}
        </div>
      </div>
    </li>
  )

  /* One section per tier, in rank order, each a heading over clean rows. No
     rail, no ticks, no indent, and NO COUNT in the heading (note 40): the
     ORDER carries the hierarchy and the rows are their own tally. `count` is
     still handed to the message so an un-migrated string with a {count}
     placeholder renders rather than throws; the shipped strings no longer
     spell it. The rows tile TWO-UP from `sm` (note 40's responsive grid) with
     a wide gutter, single file on a phone. */
  const section = (tier: Tier | "unplaced", people: TreeMember[]) => (
    <section key={tier} className="flex flex-col gap-3">
      <h3 className="label-caps ps-2.5 text-muted-foreground">
        {t(`tiers.${tier}`, { count: people.length })}
      </h3>
      <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 sm:gap-x-8">
        {people.map((person) => row(person))}
      </ul>
      {tier === "unplaced" && (
        <p className="ps-2.5 text-xs text-muted-foreground">{t("unplacedNote")}</p>
      )}
    </section>
  )

  /* The "Buildings (N)" chip group that used to close this list is gone by
     the founder's word (note 40) — see the header note. */

  return (
    /* gap-8 between sections: the generous air the founder asked for — each
       rung its own calm block, parted by space rather than by lines. */
    <div className="flex flex-col gap-8">
      {tiers.map(({ tier, people }) => section(tier, people))}
      {unplaced.length > 0 && section("unplaced", unplaced)}
    </div>
  )
}
