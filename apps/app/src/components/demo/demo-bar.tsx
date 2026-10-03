import { getTranslations } from "next-intl/server"

import { BRAND_PRESETS } from "@/components/settings/palette-presets"
import { lucentSuiteUrl } from "@/components/workspace/links"
import type { OrgContext } from "@/lib/org"

import { DemoBarClient } from "./demo-bar-client"
import { demoTemplateColours } from "./demo-brand-data"

/**
 * Mounted by the staff and portal shells; renders nothing outside a visitor's
 * private demo copy (0046). Where "Join us now" goes: NEXT_PUBLIC_JOIN_URL when
 * the deployment names it, the marketing site's subscribe page otherwise.
 */
export const DemoBar = async ({ org }: { org: OrgContext }) => {
  if (!org.isSandbox) return null
  const [t, tPreset, original] = await Promise.all([
    getTranslations("demo.bar"),
    getTranslations("property.settings.branding.presetNames"),
    demoTemplateColours(),
  ])
  const joinUrl = process.env.NEXT_PUBLIC_JOIN_URL || `${lucentSuiteUrl()}/subscribe`
  return (
    <DemoBarClient
      sandboxId={org.id}
      joinUrl={joinUrl}
      colours={{ current: { primary: org.primaryColor, accent: org.accentColor }, original }}
      presets={BRAND_PRESETS.map((p) => ({ ...p, name: tPreset(p.key) }))}
      labels={{
        badge: t("badge"),
        note: t("note"),
        switchRole: t("switchRole"),
        join: t("join"),
        brand: t("brand"),
        brandTitle: t("brandTitle"),
        brandBody: t("brandBody"),
        primary: t("primary"),
        accent: t("accent"),
        apply: t("apply"),
        applying: t("applying"),
        reset: t("reset"),
        close: t("close"),
        failed: t("failed"),
      }}
    />
  )
}
