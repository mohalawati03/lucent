"use client"

import { useState, useTransition } from "react"
import { useTranslations } from "next-intl"
import { CheckCircle2Icon, MailIcon, SendIcon } from "lucide-react"
import { toast } from "sonner"

import { ShareLink } from "@/components/settings/share-link"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  inviteTenantToPortal,
  removeTenantPortalAccess,
  resendTenantPortalInvite,
  revokeTenantPortalInvite,
  type TenantInviteState,
} from "@/components/portal/tenant/invite/actions"

type PendingInvite = { id: string; email: string; expiresLabel: string }

type Props = {
  tenantId: string
  canWrite: boolean
  hasEmail: boolean
  portalActive: boolean
  pending: PendingInvite | null
}

/**
 * The "invite this tenant to the portal" surface on the tenant detail page
 * (§8.12, §10). Manager only — the detail page renders it only for a manager,
 * and the actions re-check. Three states: the tenant already has portal access;
 * an invitation is outstanding (resend or revoke); or none yet (invite). A freshly
 * minted link is shown once for the office to share by hand, until email dispatch
 * lands in step 12.
 */
export const OfficeInvite = ({
  tenantId,
  canWrite,
  hasEmail,
  portalActive,
  pending,
}: Props) => {
  const t = useTranslations("portal.tenant.invite.office")
  const [busy, start] = useTransition()
  const [link, setLink] = useState<string | null>(null)

  const errorFor = (e: Extract<TenantInviteState, { ok: false }>["error"]) => t(`errors.${e}`)

  const run = (fn: () => Promise<TenantInviteState>) =>
    start(async () => {
      const result = await fn()
      if (!result.ok) {
        toast.error(errorFor(result.error))
        return
      }
      setLink(result.link)
      toast.success(t("sent", { email: result.email }))
    })

  // 0066: removing access is two taps — the first only arms the button.
  const [confirmRemove, setConfirmRemove] = useState(false)
  const onRemoveAccess = () =>
    start(async () => {
      const result = await removeTenantPortalAccess(tenantId)
      if (!result.ok) {
        toast.error(t("errors.server"))
        return
      }
      setConfirmRemove(false)
      toast.success(t("accessRemoved"))
    })

  const onRevoke = () =>
    start(async () => {
      const result = await revokeTenantPortalInvite(pending!.id, tenantId)
      if (!result.ok) {
        toast.error(t("errors.server"))
        return
      }
      setLink(null)
      toast.success(t("revoked"))
    })

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{t("title")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {portalActive ? (
          <>
            <p className="flex items-center gap-2 text-sm text-cleared">
              <CheckCircle2Icon className="size-4 shrink-0" aria-hidden />
              {t("active")}
            </p>
            {canWrite && (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs text-muted-foreground">{t("removeHint")}</p>
                <Button
                  type="button"
                  size="sm"
                  variant={confirmRemove ? "destructive" : "outline"}
                  onClick={() => (confirmRemove ? onRemoveAccess() : setConfirmRemove(true))}
                  disabled={busy}
                >
                  {confirmRemove ? t("removeConfirm") : t("remove")}
                </Button>
              </div>
            )}
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{t("description")}</p>

            {!canWrite ? (
              <p className="text-sm text-muted-foreground">{t("readOnly")}</p>
            ) : pending ? (
              <div className="flex flex-col gap-3 rounded-md border border-pending-surface bg-pending-surface/40 p-3">
                <p className="text-sm">
                  {t("pending", { email: pending.email })}
                </p>
                <p className="numeric text-xs text-muted-foreground">
                  {t("expires", { date: pending.expiresLabel })}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => run(() => resendTenantPortalInvite(pending.id))}
                    disabled={busy}
                  >
                    <SendIcon aria-hidden />
                    {busy ? t("working") : t("resend")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onRevoke}
                    disabled={busy}
                  >
                    {t("revoke")}
                  </Button>
                </div>
              </div>
            ) : hasEmail ? (
              <div>
                <Button
                  type="button"
                  onClick={() => run(() => inviteTenantToPortal(tenantId))}
                  disabled={busy}
                >
                  <MailIcon aria-hidden />
                  {busy ? t("inviting") : t("invite")}
                </Button>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t("noEmailHint")}</p>
            )}

            {link && (
              <div className="flex flex-col gap-2 rounded-md border border-cleared-surface bg-cleared-surface/40 p-3">
                <ShareLink link={link} />
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
