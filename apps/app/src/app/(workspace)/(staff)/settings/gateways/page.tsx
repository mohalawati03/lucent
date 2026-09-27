import type { Metadata } from "next"
import { headers } from "next/headers"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"

import {
  GatewaySettings,
  type GatewayConnection,
  type ProviderOption,
} from "@/components/property/settings/gateways/gateway-settings"
import { DemoNote } from "@/components/demo/demo-note"
import { getSessionUser, hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { ensureOwnerStepUp } from "@/lib/auth/step-up"
import { requestOrigin } from "@/lib/env"
import { getProvider, registeredProviderIds } from "@/lib/payments/gateway/registry"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The browser-tab title. For anyone but the owner the page 404s, and the 404
 * must not confirm the tab exists — so the title is the tab's name only for
 * the owner, and the plain settings title for everyone else.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.settings")
  const user = await getSessionUser()
  const isOwner = user != null && hasProductRole(user, "property", "owner")
  return { title: isOwner ? t("tabs.gateways") : t("title") }
}

/**
 * Payment gateway settings (§8.5, §8.5.1). Owner only: connecting a merchant
 * account is the owner's own act, and the connection rows are readable only under
 * payment_gateway_connections_owner_select (0006). A manager who guesses the URL
 * gets a 404 rather than an empty screen, mirroring the organisation and numbering
 * pages. The select here can never return a secret — credentials_encrypted and
 * webhook_secret_encrypted are withheld from every client grant, so only the
 * fingerprint and the verification stamps ever reach this server component, and
 * from there only they reach the browser.
 */
export default async function GatewaySettingsPage() {
  const user = await requireProductRole("property", "manager")
  if (!hasProductRole(user, "property", "owner")) notFound()

  // The live demo never holds a merchant account's keys (0046): a visitor's
  // copy says what this page is for instead of asking for real credentials.
  if ((await getOrgContext())?.isDemo) {
    const tDemo = await getTranslations("demo.settings")
    return <DemoNote title={tDemo("gatewaysTitle")} body={tDemo("gatewaysBody")} />
  }

  // §16: connecting a merchant account is the credentialed owner surface the
  // spec names first — the owner must hold 2FA before it opens.
  await ensureOwnerStepUp("/settings/gateways")

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("payment_gateway_connections")
    .select(
      "id, provider, display_name, currency, is_enabled, is_default, credentials_fingerprint, last_verified_at, last_error, created_at"
    )
    .order("created_at", { ascending: true })

  const connections: GatewayConnection[] = (data ?? []).map((row) => ({
    id: row.id as string,
    provider: row.provider as string,
    displayName: (row.display_name as string | null) ?? null,
    currency: (row.currency as string | null) ?? "OMR",
    isEnabled: Boolean(row.is_enabled),
    isDefault: Boolean(row.is_default),
    fingerprint: (row.credentials_fingerprint as string | null) ?? null,
    lastVerifiedAt: (row.last_verified_at as string | null) ?? null,
    lastError: (row.last_error as string | null) ?? null,
  }))

  // The registry is the only source of which providers can be connected; it holds
  // no credentials (§8.5), just ids and the currencies each can settle.
  const providers: ProviderOption[] = registeredProviderIds().map((id) => ({
    id,
    currencies: [...(getProvider(id)?.supportedCurrencies ?? [])],
  }))

  const origin = requestOrigin(await headers())

  return (
    <GatewaySettings
      connections={connections}
      providers={providers}
      origin={origin}
    />
  )
}
