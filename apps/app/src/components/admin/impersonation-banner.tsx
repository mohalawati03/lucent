import { getTranslations } from "next-intl/server"

import { Avatar } from "@/components/ui/avatar"
import { endImpersonation } from "@/lib/actions/impersonation"
import type { SessionUser } from "@/lib/auth"

/**
 * The unmistakable banner a workspace wears whenever a Lucent platform admin is
 * acting as one of its users (§4, §11). It renders nothing for an ordinary
 * session, and for an impersonated one it names the office, states the reason on
 * record, and offers the one control that ends it. Writes are already blocked at
 * the database, so this is the honest label on a read-only support view.
 */
export async function ImpersonationBanner({
  user,
  orgName,
}: {
  user: SessionUser
  orgName: string
}) {
  if (!user.impersonation) return null

  const t = await getTranslations("impersonation")

  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-overdue bg-overdue px-4 py-2 text-sm text-overdue-foreground md:px-8"
    >
      {/* WHOSE session this is, as a face and a name (#10). A support view is
          exactly where "you are seeing what SHE sees" has to be unmistakable,
          and the admin arrived here from a list of people, not of rows. The
          avatar is decorative because the name is right beside it.

          The fallback plate is re-tinted to the banner's own palette: the
          primitive's brand wash is measured against a CARD, and this strip is
          the overdue fill, so brand ink on brand wash would sit on it as a
          foreign patch. tailwind-merge drops the primitive's pair for these. */}
      {user.name && (
        <span className="flex min-w-0 items-center gap-2 font-semibold">
          <Avatar
            src={user.avatarUrl}
            name={user.name}
            size="xs"
            className="bg-overdue-foreground/20 text-overdue-foreground ring-1 ring-overdue-foreground/30"
          />
          <span className="truncate">{user.name}</span>
        </span>
      )}
      <span className="font-semibold">{t("acting", { org: orgName })}</span>
      <span className="opacity-90">
        {t("reason")}: {user.impersonation.reason}
      </span>
      <form action={endImpersonation} className="ms-auto">
        <input type="hidden" name="sessionId" value={user.impersonation.sessionId} />
        <button
          type="submit"
          className="rounded-md border border-current px-3 py-1 font-medium hover:bg-overdue-foreground/10 pointer-coarse:min-h-11 pointer-coarse:px-4"
        >
          {t("end")}
        </button>
      </form>
    </div>
  )
}
