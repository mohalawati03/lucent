"use client"

import { useActionState, useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { saveProfile } from "@/app/(workspace)/(staff)/profile/actions"
import { AvatarField } from "@/components/settings/avatar-field"
import { useUnsavedChanges } from "@/components/property/use-unsaved-changes"
import type { ProfileState } from "@/components/settings/schema"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export type ProfileData = {
  name: string
  email: string
  avatarUrl: string | null
}

const initial: ProfileState = { ok: false }

/**
 * "My profile" (#10): the two things about a person that the whole office sees
 * — the name they are called by and the face beside it — put somewhere they can
 * change them themselves.
 *
 * Before this, `users.avatar_url` had existed since 0003 and was referenced
 * zero times in the interface: every person in the product was a line of text.
 * The display name was worse than absent — it was set once, by whoever sent the
 * invitation, and the person it belonged to could not correct it.
 *
 * The email is shown and NOT editable here. It is the address the invitation
 * went to and the identity the session is issued against; changing it is an
 * account-recovery flow with a confirmation round trip, not a text field on a
 * profile page, and pretending otherwise would be the kind of control that
 * looks like it works.
 */
export const ProfileForm = ({ profile }: { profile: ProfileData }) => {
  const t = useTranslations("property.profile")
  const router = useRouter()
  const [state, action, pending] = useActionState(saveProfile, initial)
  const guard = useUnsavedChanges()
  // One toast per save (note 74a): each successful submit returns a distinct
  // object, and the effect can re-run with the same one when a refresh hands
  // `t` a new identity while state.ok is still true.
  const handled = useRef<ProfileState | null>(null)

  useEffect(() => {
    if (!state.ok || handled.current === state) return
    handled.current = state
    guard.release()
    toast.success(t("saved"))
    // The sidebar user block, the roster and the organisation tree all render
    // this name and this face.
    router.refresh()
  }, [state, router, t, guard])

  const nameError = !state.ok ? state.fieldErrors?.name : undefined
  const formError = !state.ok ? state.formError : undefined

  return (
    // The settings surface's calm (note 29): gap-8 between groups, p-6 inside
    // the card, a step more air between the two fields.
    <form action={action} className="flex flex-col gap-8" {...guard.formProps}>
      {/* FLAT (founder note 40): a settings card is a borderless plane on the canvas — the shadow the ui Card ships is silenced in both palettes, nothing else about the dress changes. */}
      <Card className="[--card-spacing:--spacing(6)] shadow-none">
        <CardHeader>
          <CardTitle className="text-sm">{t("sectionYou")}</CardTitle>
          <p className="text-xs text-muted-foreground">{t("subtitle")}</p>
        </CardHeader>
        <CardContent className="flex flex-col gap-7">
          <AvatarField currentAvatarUrl={profile.avatarUrl} name={profile.name} />

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="name">{t("displayName")}</Label>
              <Input
                id="name"
                name="name"
                defaultValue={profile.name}
                required
                maxLength={120}
                aria-invalid={nameError ? true : undefined}
              />
              {nameError && (
                <p className="text-xs text-destructive-ink" role="alert">
                  {t(`errors.${nameError}`)}
                </p>
              )}
              <p className="text-xs text-muted-foreground">{t("displayNameHint")}</p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="profile_email">{t("email")}</Label>
              <Input
                id="profile_email"
                value={profile.email}
                readOnly
                aria-readonly="true"
                tabIndex={-1}
                dir="ltr"
                className="pointer-events-none bg-muted text-muted-foreground"
              />
              <p className="text-xs text-muted-foreground">{t("emailNote")}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {formError && (
        <p role="alert" className="text-sm text-destructive-ink">
          {t(`errors.${formError}`)}
        </p>
      )}

      {guard.dialog}

      <div className="flex items-center gap-2">
        {/* loading, not disabled: the Button keeps its label, adds a spinner,
            marks itself aria-busy and refuses a second click, so the round trip
            cannot be posted twice. */}
        <Button type="submit" loading={pending}>
          {pending ? t("saving") : t("save")}
        </Button>
      </div>
    </form>
  )
}
