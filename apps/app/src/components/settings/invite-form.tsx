"use client"

import { useActionState, useState } from "react"
import { useTranslations } from "next-intl"

import { inviteMember } from "@/app/(workspace)/(staff)/settings/actions"
import {
  OFFICE_ROLES,
  type InviteState,
  type OfficeRole,
} from "@/components/settings/schema"
import { ShareLink } from "@/components/settings/share-link"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SelectMenu } from "@/components/ui/select-menu"

const initial: InviteState = { ok: false }

/**
 * Invite a colleague by email as manager or staff (§8.12). The invitation is
 * emailed through the notifications channel when one is live; the raw token
 * link is shown once either way, so the inviter can also share it by hand. The
 * success copy states which of the two actually happened — never more.
 */
export const InviteForm = ({ canInvite }: { canInvite: boolean }) => {
  const t = useTranslations("property.settings.team")
  const [state, action, pending] = useActionState(inviteMember, initial)
  // The menu is a controlled control, so the chosen role lives here instead of
  // in the DOM. It still POSTS as `role`: Radix mounts a hidden native select
  // carrying the name beside the trigger, so the server action reads exactly
  // the FormData key it read before.
  const [role, setRole] = useState<OfficeRole>("staff")

  return (
    // p-6 via the Card's spacing knob and a step more air between the rows
    // (note 29): the invite card opens the Team tab, so its density sets the
    // tone for the whole settings surface.
    // FLAT (founder note 40): a settings card is a borderless plane on the canvas — the shadow the ui Card ships is silenced in both palettes, nothing else about the dress changes.
    <Card className="[--card-spacing:--spacing(6)] shadow-none">
      <CardHeader>
        <CardTitle className="text-sm">{t("inviteTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {canInvite ? (
          <form action={action} className="flex flex-col gap-5">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-[1fr_auto_auto] sm:items-end">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="invite-email">{t("email")}</Label>
                <Input
                  id="invite-email"
                  name="email"
                  type="email"
                  dir="ltr"
                  autoComplete="off"
                  required
                  aria-invalid={
                    !state.ok && state.error === "invalidInput" ? true : undefined
                  }
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="invite-role">{t("role")}</Label>
                <SelectMenu
                  id="invite-role"
                  name="role"
                  value={role}
                  onValueChange={(next) => setRole(next as OfficeRole)}
                  options={OFFICE_ROLES.map((value) => ({
                    value,
                    label: t(`roles.${value}`),
                  }))}
                />
              </div>
              {/* loading, not disabled: the label stays, a spinner joins it,
                  the button goes aria-busy and a second click cannot post a
                  second invitation. */}
              <Button type="submit" loading={pending}>
                {pending ? t("inviting") : t("invite")}
              </Button>
            </div>

            {!state.ok && state.error && (
              <p role="alert" className="text-sm text-destructive-ink">
                {t(`errors.${state.error}`)}
              </p>
            )}
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">{t("inviteReadOnly")}</p>
        )}

        {state.ok && (
          <div className="flex flex-col gap-2 rounded-md border border-cleared-surface bg-cleared-surface/40 p-3">
            <p className="text-sm text-foreground">
              {t(state.delivery === "emailed" ? "inviteEmailed" : "inviteLinkReady", {
                email: state.email,
                role: t(`roles.${state.role}`),
              })}
            </p>
            <ShareLink link={state.link} />
          </div>
        )}
      </CardContent>
    </Card>
  )
}
