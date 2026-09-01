"use client"

import { useRouter } from "next/navigation"
import { useTransition } from "react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import {
  setMemberActive,
  setMemberRole,
} from "@/app/(workspace)/(staff)/settings/actions"
import { OFFICE_ROLES, type OfficeRole } from "@/components/settings/schema"
import { Avatar } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { SelectMenu } from "@/components/ui/select-menu"
import { formatDate } from "@/lib/format"
import type { Locale } from "@/i18n/config"

export type Member = {
  id: string
  name: string
  email: string
  /** The public storage URL of their picture, null until they set one (#10). */
  avatarUrl: string | null
  lastSeenAt: string | null
  isActive: boolean
  role: "owner" | "manager" | "staff" | null
}

/** Owner, then Managers, then Staff: the office's own order, and the only
 *  hierarchy this product records. */
const TIERS = ["owner", "manager", "staff"] as const
type Tier = (typeof TIERS)[number]
/** A colleague who accepted an invitation but holds no rung yet is real, is on
 *  the roster, and gets a group of their own — which is also the prompt to
 *  place them, since the control that does it now sits on their row. */
type Group = Tier | "unplaced"
const GROUPS: readonly Group[] = [...TIERS, "unplaced"]

/**
 * THE TEAM CARD — one card, not two (founder, this round).
 *
 * The page used to carry an "Organisation" card and a "Team" card that listed
 * THE SAME PEOPLE: the first grouped them by rung and said nothing you could
 * act on, the second could act but drew the office as one flat file. A reader
 * scrolled past thirty faces to reach the same thirty faces again. So the two
 * are folded together here: the tree's SECTIONS keep the hierarchy, the
 * roster's ROWS keep the actions, and every colleague is drawn once.
 *
 * What the merge lets go, because the merge itself now says it:
 *   - the scope caption ("Owner · the whole organisation") — the group heading
 *     above the row states the rung, so repeating it on every row spelled the
 *     same word twice in two type sizes;
 *   - the read-only role caption beside the name, for the same reason: the
 *     owner's row sits under a heading that reads "Owner";
 *   - the second-product badge — this is a single-product workspace since the
 *     property refactor, so a person holding a role on a second product cannot
 *     occur and the badge could never fire;
 *   - the brand wash on your own row. The quiet "you" marker is how the reader
 *     finds themselves (founder note 29b); a tinted band across a divided list
 *     reads as a selection, and this card selects nothing.
 *
 * Kept exactly as it was: who may change a role (never the owner's row, never
 * your own), who may deactivate (the owner's row only if you are the owner),
 * the shared `pending` transition that locks every control while one call is in
 * flight, the toasts, and both server actions untouched (§8.12, mirroring the
 * RLS in 0006).
 *
 * RTL is free: logical insets, flex children and `gap`, no direction branch.
 */
export const MemberList = ({
  members,
  viewerId,
  viewerIsOwner,
  locale,
  seniorFirst = true,
}: {
  members: Member[]
  viewerId: string
  viewerIsOwner: boolean
  locale: Locale
  /** The toolbar's role sort, honoured by the GROUP order (see below). */
  seniorFirst?: boolean
}) => {
  const t = useTranslations("property.settings.team")
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  const onRole = (id: string, role: OfficeRole) =>
    startTransition(async () => {
      const res = await setMemberRole(id, role)
      if (res.ok) {
        toast.success(t("roleChanged"))
        router.refresh()
      } else {
        toast.error(t("actionFailed"))
      }
    })

  const onActive = (id: string, active: boolean) =>
    startTransition(async () => {
      const res = await setMemberActive(id, active)
      if (res.ok) {
        toast.success(active ? t("reactivated") : t("deactivated"))
        router.refresh()
      } else {
        toast.error(t("actionFailed"))
      }
    })

  /* The page hands this list already filtered and already ordered, and the
     order INSIDE each group is that order untouched — so "recently active
     first" still means something once the office is grouped.

     The GROUP order is the one thing the grouping decides, and it follows the
     toolbar too: "Role: least senior first" flips the sections rather than
     leaving two sort choices that draw the identical page. The flipped run is
     exactly the page's own RANK comparator read backwards (no role, staff,
     managers, owner), so the card and the control never disagree. */
  const groups = GROUPS.map((group) => ({
    group,
    people: members.filter((member) =>
      group === "unplaced" ? member.role === null : member.role === group
    ),
  })).filter((entry) => entry.people.length > 0)

  if (!seniorFirst) groups.reverse()

  const row = (member: Member) => {
    const isSelf = member.id === viewerId
    const isOwnerRow = member.role === "owner"
    // The owner's row and your own are managed elsewhere or not at all.
    const mayEditRole = !isSelf && !isOwnerRow
    const mayToggleActive = !isSelf && (!isOwnerRow || viewerIsOwner)

    return (
      // py-4 (note 29): a face, two lines of text and controls need a hand's
      // width of row, and the tighter setting read as a spreadsheet.
      <li
        key={member.id}
        className="flex flex-wrap items-center justify-between gap-3 py-4"
      >
        {/* A face, not a text row (#10, reference-B DNA): the roster is the one
            page in the product that is entirely about people, and it was the
            one that showed none of them. Size "md" (40px) is the page's size —
            it was already settled between the two cards this one replaces. No
            tint and no plateClassName: ui/avatar.tsx owns the fallback on its
            own layer, so this list, the rail foot and the profile field are the
            one brand pastel by construction. */}
        <div className="flex min-w-0 items-center gap-3">
          <Avatar src={member.avatarUrl} name={member.name} size="md" />
          <div className="min-w-0">
            {/* THE "you" MARKER, GIVEN ROOM (founder note 29b): its own
                baseline item, a full word of gap, the neutral muted aside tone,
                and `shrink-0` so the name truncates before the marker does. */}
            <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <span className="min-w-0 truncate text-sm font-medium">
                {member.name}
              </span>
              {isSelf && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {t("you")}
                </span>
              )}
            </p>
            {/* ONE CAPTION LINE, NOT TWO (this round): the address and the last
                sighting are both quiet facts about the same person, so they
                share a baseline and drop to a second line only when they must.
                That is a whole line of height back on every row — part of the
                space the merge was asked for. `dir="ltr"` stays on the ADDRESS
                alone; the sighting is a translated phrase and reads with the
                page. */}
            <p className="flex min-w-0 flex-wrap items-baseline gap-x-3 text-xs text-muted-foreground">
              <span className="min-w-0 truncate" dir="ltr">
                {member.email}
              </span>
              <span className="shrink-0">
                {member.lastSeenAt
                  ? t("lastSeen", { date: formatDate(member.lastSeenAt, locale) })
                  : t("neverSignedIn")}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* A deactivated colleague stays on the list (their history is still
              in the audit trail) and says so in a word, rather than being
              dimmed into something the reader has to guess at. */}
          {!member.isActive && <Badge variant="outline">{t("inactive")}</Badge>}

          {mayEditRole && (
            /* A colleague with no role yet holds the empty value, which the
               menu shows as the muted "No role" placeholder — the honest
               reading, where the old native control had no way to say it and
               sat on "Staff" as though the role were already set. */
            <SelectMenu
              aria-label={t("role")}
              value={member.role ?? ""}
              placeholder={t("noRole")}
              disabled={pending}
              onValueChange={(role) => onRole(member.id, role as OfficeRole)}
              options={OFFICE_ROLES.map((role) => ({
                value: role,
                label: t(`roles.${role}`),
              }))}
              align="end"
              className="w-auto"
            />
          )}

          {mayToggleActive &&
            (member.isActive ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={pending}
                onClick={() => onActive(member.id, false)}
              >
                {t("deactivate")}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() => onActive(member.id, true)}
              >
                {t("reactivate")}
              </Button>
            ))}
        </div>
      </li>
    )
  }

  /* One section per rung: a quiet uppercase label in the muted aside tone — not
     a pill, and NO COUNT (note 40: "Managers (2)" made the office read as an
     inventory, and the rows under a heading are their own tally). `count` is
     still handed to the message so an un-migrated string carrying a {count}
     placeholder renders rather than throws.

     Hairlines divide the rows INSIDE a group; only space divides the groups, so
     the eye reads three calm blocks rather than one ruled ledger. */
  const section = ({ group, people }: { group: Group; people: Member[] }) => (
    <section key={group} className="flex flex-col gap-1">
      <h3 className="label-caps text-muted-foreground">
        {t(`tiers.${group}`, { count: people.length })}
      </h3>
      <ul className="flex flex-col divide-y divide-border">
        {people.map((person) => row(person))}
      </ul>
      {group === "unplaced" && (
        <p className="pt-1 text-xs text-muted-foreground">{t("unplacedNote")}</p>
      )}
    </section>
  )

  return (
    /* gap-8 between the rungs: the generous air the founder asked for, each
       rung its own calm block, parted by space rather than by lines. */
    <div className="flex flex-col gap-8">
      {groups.map((entry) => section(entry))}
    </div>
  )
}
