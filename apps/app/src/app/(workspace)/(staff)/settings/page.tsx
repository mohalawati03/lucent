import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { InviteForm } from "@/components/settings/invite-form"
import { InviteList, type PendingInvite } from "@/components/settings/invite-list"
import { MemberList, type Member } from "@/components/settings/member-list"
import { TeamFilters } from "@/components/settings/team-filters"
import { ListToolbar } from "@/components/shared/list-toolbar"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, PRODUCT, requireProductRole } from "@/lib/auth"
import { daysUntil, displayName } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

/** The browser-tab title, the tab's own name (the buildings-page pattern). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.settings.tabs")
  return { title: t("team") }
}

/**
 * Team settings (§8.12): the office roster and the pending invitations. RLS
 * scopes every read — the colleague roster (users), the property role rows
 * (user_product_roles, manager-readable), and invitations (manager-reachable,
 * token_hash withheld). Only office invitations (manager/staff) are shown; a
 * portal invite is not a team invite.
 */
type Sort = "name" | "role" | "lastSeen"

/** Owner first, then manager, then staff, then anyone not yet placed. */
const RANK: Record<string, number> = { owner: 0, manager: 1, staff: 2 }

export default async function TeamSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{
    role?: string
    status?: string
    sort?: string
    dir?: string
  }>
}) {
  const user = await requireProductRole(PRODUCT, "manager")
  const [locale, params] = await Promise.all([resolveLocale(), searchParams])
  const t = await getTranslations("property.settings.team")
  const viewerIsOwner = hasProductRole(user, PRODUCT, "owner")
  const org = await getOrgContext()

  const roleFilter =
    params.role === "owner" ||
    params.role === "manager" ||
    params.role === "staff" ||
    params.role === "none"
      ? params.role
      : ""
  const statusFilter =
    params.status === "active" || params.status === "inactive" ? params.status : ""
  const sort: Sort =
    params.sort === "role" || params.sort === "lastSeen" ? params.sort : "name"
  const dir = params.dir === "desc" ? "desc" : "asc"

  const supabase = await createServerSupabase()

  const [usersRes, rolesRes, invitesRes] = await Promise.all([
    supabase
      // avatar_url joins the existing select rather than adding a query: it has
      // been on the row since 0003 and was referenced nowhere in the interface,
      // which is why every colleague was a line of text (#10).
      .from("users")
      // name_ar joins the select for the same reason avatar_url did: the column
      // is there (0036) and the roster was the one place left naming a colleague
      // in whichever script their row happened to hold.
      .select("id, name, name_ar, email, avatar_url, last_seen_at, is_active")
      .order("is_active", { ascending: false })
      .order("name", { ascending: true }),
    // The role rows, read whole and narrowed to the property rung below. The
    // read is left unfiltered on purpose: it is the one RLS-scoped query that
    // already answers "what does this office look like", and adding a filter
    // here would buy nothing a `product === PRODUCT` test in the loop does not.
    supabase.from("user_product_roles").select("user_id, product, role"),
    supabase
      .from("invitations")
      .select("id, email, role, expires_at")
      .in("role", ["staff", "manager"])
      .is("accepted_at", null)
      .is("revoked_at", null)
      .order("created_at", { ascending: false }),
    // The buildings read that used to ride here fed the org chart's
    // "Buildings (N)" chip group; the founder removed that group (note 40),
    // so the page no longer pays for a query nothing renders.
  ])

  type Rung = "owner" | "manager" | "staff"

  // The property rung: what the card edits, and what it groups people by.
  // The per-product tally that used to be built alongside it fed the old
  // organisation chart's second-product badge; that card is gone (see below),
  // and this workspace has held one product since the property refactor.
  const roleByUser = new Map<string, Rung>()
  for (const row of rolesRes.data ?? []) {
    if ((row.product as string) === PRODUCT) {
      roleByUser.set(row.user_id as string, row.role as Rung)
    }
  }

  const people = (usersRes.data ?? []).map((row) => ({
    id: row.id as string,
    // The reader's language decides which script a colleague's name is in, by
    // the same rule that names a building or an owner. Falls back to the Latin
    // form, then to the email, so a row can never render as a blank line.
    name:
      displayName(row.name as string | null, row.name_ar as string | null, locale) ||
      ((row.email as string | null) ?? ""),
    email: (row.email as string | null) ?? "",
    avatarUrl: (row.avatar_url as string | null) ?? null,
    lastSeenAt: row.last_seen_at as string | null,
    isActive: Boolean(row.is_active),
    role: roleByUser.get(row.id as string) ?? null,
  }))

  /* One narrowing and one ordering, and now ONE surface to hand them to. The
     set is an office roster, already fully read above, so this is a server-side
     pass over rows in hand — no second query, no browser filter. */
  const roster = people
    .filter((person) => {
      if (roleFilter === "none" ? person.role !== null : roleFilter && person.role !== roleFilter)
        return false
      if (statusFilter === "active" && !person.isActive) return false
      if (statusFilter === "inactive" && person.isActive) return false
      return true
    })
    .sort((a, z) => {
      const factor = dir === "desc" ? -1 : 1
      if (sort === "role") {
        const rank = (r: string | null) => (r === null ? 3 : (RANK[r] ?? 3))
        const byRank = rank(a.role) - rank(z.role)
        // Within a rung, still alphabetical: a tie that reshuffles on every
        // render is a list the reader cannot keep their place in.
        return (byRank !== 0 ? byRank : a.name.localeCompare(z.name, locale)) * factor
      }
      if (sort === "lastSeen") {
        // Never signed in sorts as the oldest possible sighting, which is what
        // it is, rather than jumping to the top of a "most recent" list.
        const seen = (v: string | null) => (v ? Date.parse(v) : 0)
        const bySeen = seen(a.lastSeenAt) - seen(z.lastSeenAt)
        return (bySeen !== 0 ? bySeen : a.name.localeCompare(z.name, locale)) * factor
      }
      return a.name.localeCompare(z.name, locale) * factor
    })

  const members: Member[] = roster

  const invites: PendingInvite[] = (invitesRes.data ?? []).map((row) => ({
    id: row.id as string,
    email: row.email as string,
    role: row.role as "staff" | "manager",
    expiresAt: row.expires_at as string,
    // daysUntil reads the clock in the date lib, not here in render; negative
    // means the expiry is a day or more past. The acceptance action re-checks
    // to the second, so a borderline invite is refused there if truly expired.
    expired: (daysUntil(row.expires_at as string) ?? 0) < 0,
  }))

  return (
    // The overview's rhythm, not a form stack's (note 29): gap-8 between the
    // groups, and p-6 inside each card via the Card's own spacing knob.
    <div className="flex flex-col gap-8">
      <InviteForm canInvite={!org?.isReadOnly} />

      {/* FLAT (founder note 40): a settings card is a borderless plane on the canvas — the shadow the ui Card ships is silenced in both palettes, nothing else about the dress changes. */}
      <Card className="[--card-spacing:--spacing(6)] shadow-none">
        <CardHeader>
          <CardTitle className="text-sm">{t("pendingTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <InviteList invites={invites} locale={locale} />
        </CardContent>
      </Card>

      {/* The toolbar governing the team card below it. No view switcher: there
          is one drawing of the office now, and it is the shape it needs to be.
          Both orders it writes still land — the card keeps the incoming order
          inside each rung, and flips the rungs themselves when the reader asks
          for the least senior first. */}
      <ListToolbar
        listKey="team"
        className="pb-0"
        viewSwitcher={false}
        filters={<TeamFilters role={roleFilter} status={statusFilter} />}
        sort={{
          /* ONE LIST OF WHOLE ORDERS (founder item 6), the same grammar every
             register in the product now wears. This was the last surface still
             splitting an order into a "Sort by" radio group plus a separate
             "Direction" one — two controls the reader had to multiply together
             to ask "who has been quiet the longest". Each line below is that
             multiplication already worked out, and each writes the SAME two
             params the roster and the chart above have always read, so a
             bookmarked order still opens the same office.

             The directions carry the meaning the comparator gives them: role
             ascends through the RANK table (owner, manager, staff, unplaced),
             so ascending is the most senior first; a last-seen timestamp
             ascends into the past, so descending is who was here most
             recently. */
          choices: [
            { value: "name", dir: "asc", label: t("sortChoices.nameAsc") },
            { value: "name", dir: "desc", label: t("sortChoices.nameDesc") },
            { value: "role", dir: "asc", label: t("sortChoices.roleAsc") },
            { value: "role", dir: "desc", label: t("sortChoices.roleDesc") },
            {
              value: "lastSeen",
              dir: "desc",
              label: t("sortChoices.lastSeenDesc"),
            },
            {
              value: "lastSeen",
              dir: "asc",
              label: t("sortChoices.lastSeenAsc"),
            },
          ],
          value: sort,
          dir,
          defaultValue: "name",
          defaultDir: "asc",
        }}
      />

      {/* ONE TEAM CARD (founder, this round). An "Organisation" card listing
          the office by rung sat directly above a "Team" card listing the same
          people flat — the same faces twice, a screen apart, and only the
          second one could do anything. The card below is both: the rungs are
          its sections, the roster row is its row. */}
      <Card className="[--card-spacing:--spacing(6)] shadow-none">
        <CardHeader>
          <CardTitle className="text-sm">{t("rosterTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          {members.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noMatches")}</p>
          ) : (
            <MemberList
              members={members}
              viewerId={user.id}
              viewerIsOwner={viewerIsOwner}
              locale={locale}
              /* "Role: least senior first" turns the card upside down rather
                 than drawing the same page twice — the rungs are the sort now. */
              seniorFirst={!(sort === "role" && dir === "desc")}
            />
          )}
        </CardContent>
      </Card>
    </div>
  )
}
