import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { StripesControl } from "@/components/preferences/stripes-control"
import { SettingsTabStrip } from "@/components/settings/settings-tab-strip"
import { ProfileForm, type ProfileData } from "@/components/settings/profile-form"
import { PageHeader } from "@/components/shared/page-header"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { requireSessionUser } from "@/lib/auth"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.profile")
  return { title: t("title") }
}

/**
 * "My profile" (#10) — display name, profile picture, and the one workspace
 * preference that follows the person rather than the office.
 *
 * ── why it is NOT under /settings ──────────────────────────────────────────
 *
 * The settings shell is gated at requireProductRole("property", "manager"), for
 * good reason: everything under it is about the OFFICE. A staff member cannot
 * open it at all — and a staff member is exactly who needs somewhere to set
 * their own name and face. So this page lives beside settings rather than
 * inside it, behind requireSessionUser() alone: every colleague can reach their
 * own profile, and nothing about the office is on it.
 *
 * Living outside the shell used to mean losing the tab strip (note 71): a
 * manager opening "My profile" from the strip watched the strip vanish and had
 * to click Back to reach the next tab. SettingsTabStrip reads the session for
 * itself — for a manager it renders the identical strip with this tab lit, and
 * for a staff member it renders nothing, because there is no settings surface
 * for a strip to map.
 *
 * ── what it reads ──────────────────────────────────────────────────────────
 *
 * One row, the caller's own, chosen by the session's user id. users_self_update
 * (0006) is the write boundary and the column grant is the second one; this
 * read needs neither because a member may already read the roster.
 */

/**
 * THREE mini table rows (founder note 41 — the two-row sample could not show
 * the ALTERNATION that is the whole meaning of "striped": with one body row
 * the tint read as a selected row, not a rhythm). Row one stands plain, row
 * two takes the tint, row three stands plain again — tint, no tint, tint is
 * a pattern only three rows can draw. The tinted row uses the EXACT mix the
 * zebra rule in globals.css paints (4% of --foreground over the card), so the
 * sample is the truth of the choice in both palettes, not an artist's
 * impression. Decorative, so hidden from readers who cannot see it — the
 * control beside it carries the accessible name and state.
 */
const StripeSample = ({ striped, caption }: { striped: boolean; caption: string }) => (
  <div className="flex flex-col items-center gap-1">
    <div className="w-28 overflow-hidden rounded-md border border-hairline bg-card">
      <div className="flex h-4 items-center px-2">
        <span className="h-1 w-14 rounded-full bg-border" />
      </div>
      <div
        className={
          striped
            ? "flex h-4 items-center bg-[color-mix(in_oklab,var(--foreground)_4%,transparent)] px-2"
            : "flex h-4 items-center border-t border-hairline px-2"
        }
      >
        <span className="h-1 w-10 rounded-full bg-border" />
      </div>
      <div
        className={
          striped
            ? "flex h-4 items-center px-2"
            : "flex h-4 items-center border-t border-hairline px-2"
        }
      >
        <span className="h-1 w-12 rounded-full bg-border" />
      </div>
    </div>
    <span className="text-2xs text-muted-foreground">{caption}</span>
  </div>
)

export default async function ProfilePage() {
  const user = await requireSessionUser()
  const [t, tPrefs] = await Promise.all([
    getTranslations("property.profile"),
    getTranslations("preferences"),
  ])

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("users")
    .select("name, email, avatar_url")
    .eq("id", user.id)
    .maybeSingle()

  const profile: ProfileData = {
    // Falling back to the session rather than to an empty string: a person
    // invited by email and never named still sees who they are.
    name: (data?.name as string | null) ?? user.name ?? "",
    email: (data?.email as string | null) ?? user.email,
    avatarUrl: (data?.avatar_url as string | null) ?? null,
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t("title")} description={t("description")} />

      {/* The way onward, not merely back (note 71): the same strip every
          settings tab shows, with this tab lit. It replaced a lone "Back to
          settings" link — a map beats a rope. Renders nothing for a staff
          member, who has no settings surface to map. */}
      <SettingsTabStrip />

      <div className="flex flex-col gap-6">
        <ProfileForm profile={profile} />

        {/* ONE preference lives here now (note 70): striped tables. Language
            and theme moved to the header controls on every page — repeating
            them here made this card a second settings surface, and the founder
            asked for the duplication to go. Striped tables (note 16) is a
            browser preference — a cookie, no users column — so it could not
            follow them into the header pair and this stays its home. */}
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{t("sectionPreferences")}</CardTitle>
            <p className="text-xs text-muted-foreground">{t("preferencesNote")}</p>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-x-8 gap-y-4">
            <StripesControl />
            {/* The choice, drawn: three mini rows striped, three plain (note
                41), so nobody has to toggle a whole workspace to learn what
                "On" means. */}
            <div aria-hidden className="flex items-center gap-4">
              <StripeSample striped caption={tPrefs("stripesOn")} />
              <StripeSample striped={false} caption={tPrefs("stripesOff")} />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
