"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import {
  resendInvitation,
  revokeInvitation,
} from "@/app/(workspace)/(staff)/settings/actions"
import { ShareLink } from "@/components/settings/share-link"
import { Button } from "@/components/ui/button"
import { formatDate } from "@/lib/format"
import type { Locale } from "@/i18n/config"

export type PendingInvite = {
  id: string
  email: string
  role: "staff" | "manager"
  expiresAt: string
  expired: boolean
}

/**
 * Pending team invitations with resend and revoke (§8.12). Resend mints a fresh
 * link (the old token cannot be re-shown), emails it to the invitee when a live
 * channel exists, and displays it inline; revoke is terminal. The toast states
 * whether the fresh invitation was emailed or is link-only.
 */
export const InviteList = ({
  invites,
  locale,
}: {
  invites: PendingInvite[]
  locale: Locale
}) => {
  const t = useTranslations("property.settings.team")
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  // The resent link lives above the list, not on the row: resend revokes the old
  // invitation, so its row is gone after the refresh, and a link pinned to it
  // would vanish with it.
  const [resentLink, setResentLink] = useState<string | null>(null)

  const onRevoke = (id: string) =>
    startTransition(async () => {
      const res = await revokeInvitation(id)
      if (res.ok) {
        toast.success(t("revoked"))
        router.refresh()
      } else {
        toast.error(t("actionFailed"))
      }
    })

  const onResend = (id: string) =>
    startTransition(async () => {
      const res = await resendInvitation(id)
      if (res.ok) {
        setResentLink(res.link)
        toast.success(t(res.delivery === "emailed" ? "resentEmailed" : "resent"))
        router.refresh()
      } else {
        toast.error(t("actionFailed"))
      }
    })

  if (invites.length === 0 && !resentLink) {
    return <p className="text-sm text-muted-foreground">{t("noInvites")}</p>
  }

  return (
    <div className="flex flex-col gap-3">
      {resentLink && (
        <div className="rounded-md border border-cleared-surface bg-cleared-surface/40 p-3">
          <ShareLink link={resentLink} />
        </div>
      )}
      {/* py-4 rows (note 29): a divided list breathes through its row height,
          and these rows were a step tighter than the roster below them. */}
      <ul className="flex flex-col divide-y divide-border">
        {invites.map((invite) => (
        <li key={invite.id} className="flex flex-col gap-2 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              {/* THE ROLE IS A CAPTION, NOT A PILL (founder note 29a). A
                  bordered chip on every row turned a two-fact list into a wall
                  of badges, and the role is the smaller of the two facts: the
                  address is who this invitation is for, the rung is a footnote
                  to it. So it sits inline beside the address at the neutral
                  muted aside tone (founder, brown hunt: the warm tertiary
                  read tan beside the address, exactly as the roster's "you"
                  marker did).
                  dir="ltr" stays on the ADDRESS alone — the caption is a
                  translated word and must read with the page. */}
              <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                <span className="min-w-0 truncate text-sm font-medium" dir="ltr">
                  {invite.email}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {t(`roles.${invite.role}`)}
                </span>
              </p>
              <p className="text-xs text-muted-foreground">
                {invite.expired
                  ? t("inviteExpired")
                  : t("inviteExpires", { date: formatDate(invite.expiresAt, locale) })}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() => onResend(invite.id)}
              >
                {t("resend")}
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={pending}
                onClick={() => onRevoke(invite.id)}
              >
                {t("revoke")}
              </Button>
            </div>
          </div>
        </li>
        ))}
      </ul>
    </div>
  )
}
