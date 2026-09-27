import { getTranslations } from "next-intl/server"

import { lucentSuiteUrl } from "@/components/workspace/links"
import type { OrgContext } from "@/lib/org"

import { DemoBarClient } from "./demo-bar-client"

/**
 * Mounted by the staff and portal shells; renders nothing outside a visitor's
 * private demo copy (0046). Where "Join us now" goes: NEXT_PUBLIC_JOIN_URL when
 * the deployment names it, the marketing site's subscribe page otherwise.
 */
export const DemoBar = async ({ org }: { org: OrgContext }) => {
  if (!org.isSandbox) return null
  const t = await getTranslations("demo.bar")
  const joinUrl = process.env.NEXT_PUBLIC_JOIN_URL || `${lucentSuiteUrl()}/subscribe`
  return (
    <DemoBarClient
      sandboxId={org.id}
      joinUrl={joinUrl}
      labels={{
        badge: t("badge"),
        note: t("note"),
        switchRole: t("switchRole"),
        join: t("join"),
      }}
    />
  )
}
