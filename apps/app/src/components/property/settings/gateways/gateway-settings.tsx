"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import {
  KeyRoundIcon,
  Loader2Icon,
  PlusIcon,
  ShieldCheckIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"

import {
  removeGatewayConnection,
  saveGatewayConnection,
  verifyGatewayConnection,
} from "@/lib/payments/gateway/actions"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { EmptyState } from "@/components/shared/empty-state"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { selectClass } from "@/components/ui/select"

import { setGatewayDefault, setGatewayEnabled } from "./actions"

export type GatewayConnection = {
  id: string
  provider: string
  displayName: string | null
  currency: string
  isEnabled: boolean
  isDefault: boolean
  fingerprint: string | null
  lastVerifiedAt: string | null
  lastError: string | null
}

export type ProviderOption = { id: string; currencies: string[] }

/** ISO date only, Western digits, so the stamp reads the same in either locale. */
const dateOnly = (iso: string | null): string => (iso ? iso.slice(0, 10) : "")

/**
 * The credential form, shared by "connect a new gateway" and "rotate an existing
 * one". The secret and webhook fields are write-only: they submit and clear, and
 * nothing is ever read back into them (the saved secret is never fetched — the
 * server returns only a fingerprint). `provider` is fixed when rotating and chosen
 * from a dropdown of not-yet-connected providers when connecting.
 */
const CredentialForm = ({
  mode,
  providers,
  fixedProvider,
  fixedCurrency,
  onDone,
}: {
  mode: "connect" | "rotate"
  providers: ProviderOption[]
  fixedProvider?: string
  fixedCurrency?: string
  onDone?: () => void
}) => {
  const t = useTranslations("gateway")
  const router = useRouter()
  const [pending, start] = useTransition()

  const first = fixedProvider ?? providers[0]?.id ?? ""
  const [provider, setProvider] = useState(first)

  const currenciesFor = (id: string): string[] =>
    providers.find((p) => p.id === id)?.currencies ?? ["OMR"]
  const [currency, setCurrency] = useState(
    fixedCurrency ?? currenciesFor(first)[0] ?? "OMR"
  )

  const onProviderChange = (id: string) => {
    setProvider(id)
    setCurrency(currenciesFor(id)[0] ?? "OMR")
  }

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const secretKey = String(data.get("secret_key") ?? "").trim()
    const webhookSecret = String(data.get("webhook_secret") ?? "").trim()
    const publishableKey = String(data.get("publishable_key") ?? "").trim()
    const displayName = String(data.get("display_name") ?? "").trim()

    if (!secretKey || !webhookSecret) {
      toast.error(t("errors.server"))
      return
    }

    const credentials: Record<string, string> = { secretKey }
    if (publishableKey) credentials.publishableKey = publishableKey

    start(async () => {
      const result = await saveGatewayConnection({
        provider,
        displayName: displayName || undefined,
        currency,
        credentials,
        webhookSecret,
      })
      if (!result.ok) {
        toast.error(t(`errors.${result.message}`))
        return
      }
      toast.success(t("saved"))
      form.reset()
      onDone?.()
      router.refresh()
    })
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${mode}-provider`}>{t("provider")}</Label>
          {fixedProvider ? (
            <Input
              id={`${mode}-provider`}
              value={t(`providers.${fixedProvider}`)}
              readOnly
              disabled
            />
          ) : (
            <select
              id={`${mode}-provider`}
              value={provider}
              onChange={(e) => onProviderChange(e.target.value)}
              className={selectClass}
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {t(`providers.${p.id}`)}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${mode}-currency`}>{t("currency")}</Label>
          <select
            id={`${mode}-currency`}
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            disabled={Boolean(fixedCurrency)}
            className={selectClass}
          >
            {currenciesFor(provider).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor={`${mode}-display`}>
            {t("displayName")}{" "}
            <span className="text-xs font-normal text-muted-foreground">
              ({t("optional")})
            </span>
          </Label>
          <Input id={`${mode}-display`} name="display_name" maxLength={80} autoComplete="off" />
        </div>

        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor={`${mode}-secret`}>{t("secretKey")}</Label>
          <Input
            id={`${mode}-secret`}
            name="secret_key"
            type="password"
            dir="ltr"
            autoComplete="off"
            maxLength={200}
          />
          <p className="text-xs text-muted-foreground">{t("secretKeyHint")}</p>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${mode}-publishable`}>
            {t("publishableKey")}{" "}
            <span className="text-xs font-normal text-muted-foreground">
              ({t("optional")})
            </span>
          </Label>
          <Input
            id={`${mode}-publishable`}
            name="publishable_key"
            dir="ltr"
            autoComplete="off"
            maxLength={200}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${mode}-webhook`}>{t("webhookSecret")}</Label>
          <Input
            id={`${mode}-webhook`}
            name="webhook_secret"
            type="password"
            dir="ltr"
            autoComplete="off"
            maxLength={200}
          />
        </div>
      </div>

      <p className="text-xs text-muted-foreground">{t("writeOnlyNote")}</p>

      <div className="flex gap-2">
        <Button type="submit" disabled={pending || !provider}>
          {pending && <Loader2Icon className="animate-spin" aria-hidden />}
          {pending ? t("saving") : t("save")}
        </Button>
        {onDone && (
          <Button type="button" variant="ghost" onClick={onDone} disabled={pending}>
            {t("cancel")}
          </Button>
        )}
      </div>
    </form>
  )
}

/** One connected gateway: its status, fingerprint, verification stamps, the
 *  webhook URL to paste into the provider dashboard, and the owner controls. */
const ConnectionCard = ({
  connection,
  providers,
  origin,
}: {
  connection: GatewayConnection
  providers: ProviderOption[]
  origin: string
}) => {
  const t = useTranslations("gateway")
  const router = useRouter()
  const [pending, start] = useTransition()
  const [rotating, setRotating] = useState(false)

  const webhookUrl = `${origin}/api/payments/webhook/${connection.provider}?connection=${connection.id}`

  const run = (fn: () => Promise<{ ok: boolean }>, success: string) =>
    start(async () => {
      const result = await fn()
      if (!result.ok) {
        toast.error(t("errors.server"))
        return
      }
      toast.success(success)
      router.refresh()
    })

  const onVerify = () =>
    start(async () => {
      const result = await verifyGatewayConnection(connection.provider)
      if (!result.ok) toast.error(t("verifyFailed"))
      else toast.success(t("verified"))
      router.refresh()
    })

  const onRemove = () => {
    if (!window.confirm(t("confirmRemove"))) return
    run(() => removeGatewayConnection(connection.provider), t("removed"))
  }

  return (
    // FLAT (founder note 40): a settings card is a borderless plane on the canvas — the ui Card shadow is silenced on every settings tab.
    <Card className="shadow-none">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle className="flex items-center gap-2 text-sm">
            {t(`providers.${connection.provider}`)}
            {connection.isDefault && (
              <Badge variant="outline">{t("isDefault")}</Badge>
            )}
            <Badge variant={connection.isEnabled ? "cleared" : "outline"}>
              {connection.isEnabled ? t("enabled") : t("disabled")}
            </Badge>
          </CardTitle>
          {connection.displayName && (
            <span className="text-xs text-muted-foreground">{connection.displayName}</span>
          )}
        </div>
        <span className="text-xs text-muted-foreground" dir="ltr">
          {connection.currency}
        </span>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        {!connection.isEnabled && (
          <p className="text-xs text-muted-foreground">{t("statusInert")}</p>
        )}

        <dl className="flex flex-col gap-1.5 text-xs">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">{t("fingerprint")}</dt>
            <dd className="numeric truncate font-medium text-foreground" dir="ltr">
              {connection.fingerprint ?? "-"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">{t("lastVerified")}</dt>
            <dd className="numeric text-foreground" dir="ltr">
              {connection.lastVerifiedAt ? dateOnly(connection.lastVerifiedAt) : t("notVerified")}
            </dd>
          </div>
          {connection.lastError && (
            <div className="flex items-start justify-between gap-3">
              <dt className="text-muted-foreground">{t("lastError")}</dt>
              <dd className="text-bounced text-end">{connection.lastError}</dd>
            </div>
          )}
        </dl>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">{t("webhookUrl")}</span>
          <code className="block overflow-x-auto whitespace-nowrap rounded-md border border-border bg-muted px-2.5 py-1.5 text-xs" dir="ltr">
            {webhookUrl}
          </code>
          <p className="text-xs text-muted-foreground">{t("webhookUrlHint")}</p>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              run(
                () => setGatewayEnabled(connection.provider, !connection.isEnabled),
                connection.isEnabled ? t("disabled") : t("enabled")
              )
            }
            disabled={pending}
          >
            {connection.isEnabled ? t("disable") : t("enable")}
          </Button>
          {!connection.isDefault && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => run(() => setGatewayDefault(connection.provider), t("isDefault"))}
              disabled={pending}
            >
              {t("makeDefault")}
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={onVerify} disabled={pending}>
            <ShieldCheckIcon aria-hidden />
            {t("verify")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRotating((v) => !v)}
            disabled={pending}
          >
            <KeyRoundIcon aria-hidden />
            {t("rotate")}
          </Button>
          <Button type="button" variant="destructive" size="sm" onClick={onRemove} disabled={pending}>
            <Trash2Icon aria-hidden />
            {t("remove")}
          </Button>
        </div>

        {rotating && (
          <div className="mt-1 rounded-md border border-border bg-muted/40 p-3">
            <p className="pb-3 text-xs text-muted-foreground">{t("rotateHint")}</p>
            <CredentialForm
              mode="rotate"
              providers={providers}
              fixedProvider={connection.provider}
              fixedCurrency={connection.currency}
              onDone={() => setRotating(false)}
            />
          </div>
        )}
      </CardContent>
    </Card>
  )
}

/**
 * Owner-only gateway settings (§8.5.1). Dense, §12: a list of connected gateways
 * with their status and controls, and a form to connect another. Every gateway
 * ships disabled and collects nothing until the owner enables it; the secret keys
 * are write-only and never rendered — only the fingerprint and verification stamps
 * ever appear.
 */
export const GatewaySettings = ({
  connections,
  providers,
  origin,
}: {
  connections: GatewayConnection[]
  providers: ProviderOption[]
  origin: string
}) => {
  const t = useTranslations("gateway")
  const [adding, setAdding] = useState(false)

  const connectedIds = new Set(connections.map((c) => c.provider))
  const available = providers.filter((p) => !connectedIds.has(p.id))

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">{t("subtitle")}</p>

      {connections.length === 0 ? (
        <EmptyState title={t("noneTitle")} body={t("noneBody")} />
      ) : (
        <div className="flex flex-col gap-4">
          <h2 className="text-sm font-semibold text-foreground">{t("connectedTitle")}</h2>
          {connections.map((c) => (
            <ConnectionCard key={c.id} connection={c} providers={providers} origin={origin} />
          ))}
        </div>
      )}

      {available.length > 0 && (
        <Card className="shadow-none">
          <CardHeader className="flex-row items-center justify-between gap-3">
            <CardTitle className="text-sm">{t("addTitle")}</CardTitle>
            {!adding && (
              <Button type="button" size="sm" onClick={() => setAdding(true)}>
                <PlusIcon aria-hidden />
                {t("connect")}
              </Button>
            )}
          </CardHeader>
          {adding && (
            <CardContent>
              <CredentialForm
                mode="connect"
                providers={available}
                onDone={() => setAdding(false)}
              />
            </CardContent>
          )}
        </Card>
      )}
    </div>
  )
}
