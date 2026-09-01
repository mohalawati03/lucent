import type { Metadata } from "next"
import Link from "next/link"
import { getTranslations } from "next-intl/server"

import { PayOnline } from "@/components/portal/tenant/pay/pay-online"
import { TransferForm } from "@/components/portal/tenant/pay/transfer-form"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { resolveLocale } from "@/i18n/locale"
import { formatDate, formatMoney } from "@/lib/format"
import { loadEnabledConnection } from "@/lib/payments/gateway/checkout"
import { resolvePayeeForContract, payeeIsPayable } from "@/lib/payments/submissions"
import { requirePortalContext } from "@/lib/portal/tenant-context"
import { createAdminClient } from "@/lib/supabase/admin"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("portal.tenant.pay")
  return { title: t("title") }
}

type ChargeRow = {
  id: string
  contract_id: string
  due_date: string
  amount_baisa: number | string
  amount_paid_baisa: number | string
  status: string
}

type SubmissionRow = {
  id: string
  amount_baisa: number | string
  status: string
  reference: string | null
  rejection_reason: string | null
  submitted_at: string
}

const num = (v: number | string | null | undefined): number => {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

const UNPAID = new Set(["due", "overdue", "partially_paid"])

const statusVariant = (status: string): "pending" | "cleared" | "bounced" =>
  status === "confirmed" ? "cleared" : status === "rejected" ? "bounced" : "pending"

/**
 * PAYING RENT — two states on one route, both now in the workspace's hand.
 *
 * The INDEX offers the charges that can still take money and shows what is
 * already in flight; choosing one opens the SUBMIT state for that charge alone.
 * Both are dressed like the office's own pages: the choices and the submissions
 * are the shared table on the borderless plane (money at the inline end, status
 * as a badge that carries its own word), each under the 20px/500 section
 * heading the workspace's cards use, and both empties are the app's EmptyState.
 *
 * ── the chrome names this page, so the index does not ───────────────────────
 * The portal chrome prints "Pay rent" at 32px over every state of this route,
 * so the index's own h1 stays in the outline and comes off the screen. The
 * SUBMIT state keeps its visible heading, because "Bank transfer" is a
 * different fact from "Pay rent" — the same relationship a record page has with
 * its section name — and its subtitle is a real instruction, not a restatement.
 *
 * ── every guard and every read is exactly where it was ──────────────────────
 * Charges and submissions are read under the tenant's own RLS
 * (rent_charges / payment_submissions _tenant_portal_select), so no charge id
 * from the URL can reach outside their tenancies; the enabled-gateway probe
 * still runs under the admin client and still yields nothing but a boolean,
 * because credentials_encrypted is off every client grant; the payee is still
 * resolved per contract and still gated by payeeIsPayable.
 */
export default async function TenantPayPage({
  searchParams,
}: {
  searchParams: Promise<{ charge?: string; checkout?: string }>
}) {
  const [{ charge: chargeParam, checkout: checkoutParam }, locale, t, tp] =
    await Promise.all([
      searchParams,
      resolveLocale(),
      getTranslations("portal.tenant.pay"),
      getTranslations("payments"),
    ])

  const context = await requirePortalContext()
  const supabase = await createServerSupabase()

  // Whether the office has an enabled gateway decides if the pay-online surface
  // shows at all (§8.5 line 765). credentials_encrypted is off every client grant,
  // so this read is under the admin client; a tenant can never see the connection
  // itself, only whether a "pay by card" button should appear.
  const admin = createAdminClient()
  const payOnlineAvailable = Boolean(
    await loadEnabledConnection(admin, context.tenant.orgId)
  )

  // The banner shown when the tenant returns from the provider's hosted checkout.
  // The webhook is authoritative for crediting, so a "success" return is reported
  // as "being confirmed" rather than claiming the money has landed. Status washes
  // stay borderless like every other plane here, and take the workspace card's
  // own radius so the page has one geometry.
  const banner =
    checkoutParam === "success" ? (
      <p
        role="status"
        className="mb-3 rounded-card bg-pending-surface px-6 py-4 text-sm text-pending"
      >
        {tp("pending")}
      </p>
    ) : checkoutParam === "cancelled" ? (
      <p
        role="status"
        className="mb-3 rounded-card bg-card px-6 py-4 text-sm text-muted-foreground"
      >
        {tp("cancelled")}
      </p>
    ) : null

  // Every read here is under the tenant's own RLS (rent_charges/payment_submissions
  // _tenant_portal_select), so no contract or charge id from the URL can reach
  // outside their own tenancies.
  const [chargesRes, subsRes] = await Promise.all([
    supabase
      .from("rent_charges")
      .select("id, contract_id, due_date, amount_baisa, amount_paid_baisa, status")
      .is("deleted_at", null)
      .order("due_date", { ascending: true }),
    supabase
      .from("payment_submissions")
      .select("id, amount_baisa, status, reference, rejection_reason, submitted_at")
      .is("deleted_at", null)
      .order("submitted_at", { ascending: false }),
  ])

  const charges = (chargesRes.data ?? []) as ChargeRow[]
  const submissions = (subsRes.data ?? []) as SubmissionRow[]

  const unpaid = charges.filter(
    (c) => UNPAID.has(c.status) && num(c.amount_baisa) - num(c.amount_paid_baisa) > 0
  )

  const selected = chargeParam ? unpaid.find((c) => c.id === chargeParam) : undefined

  // ── the submit surface for one selected charge ──────────────────────────────
  if (selected) {
    const outstanding = num(selected.amount_baisa) - num(selected.amount_paid_baisa)
    const payee = await resolvePayeeForContract(supabase, selected.contract_id)

    const canTransfer = payeeIsPayable(payee) && payee

    return (
      <div className="flex w-full flex-col">
        <PageHeader
          title={t("submitTitle")}
          description={t("submitSubtitle")}
          rule={false}
        />
        <div className="flex flex-col gap-3">
          {banner}
          {payOnlineAvailable && (
            <PayOnline
              chargeId={selected.id}
              amountLabel={formatMoney(outstanding, locale)}
            />
          )}
          {canTransfer ? (
            <TransferForm
              chargeId={selected.id}
              amountLabel={formatMoney(outstanding, locale)}
              payee={payee}
            />
          ) : (
            !payOnlineAvailable && (
              <EmptyState title={t("noPayeeTitle")} body={t("noPayeeBody")} />
            )
          )}
          <Button asChild variant="ghost" size="sm" className="self-start">
            <Link href="/portal/pay">{t("back")}</Link>
          </Button>
        </div>
      </div>
    )
  }

  // ── the index: choose a charge to pay, and see submissions in flight ─────────
  return (
    <div className="flex w-full flex-col">
      <PageHeader title={t("title")} titleHidden rule={false} />
      {banner}

      <div className="flex flex-col gap-6">
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-medium text-foreground">{t("chooseTitle")}</h2>
          {unpaid.length === 0 ? (
            <EmptyState title={t("nothingDueTitle")} body={t("nothingDueBody")} />
          ) : (
            <Table label={t("chooseTitle")} minWidth="26rem" surface="plane">
              <TableHeader>
                <TableRow interactive={false}>
                  <TableHead>{t("cols.due")}</TableHead>
                  <TableHead money>{t("cols.amount")}</TableHead>
                  <TableHead>{t("cols.status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {unpaid.map((c) => {
                  const outstanding =
                    num(c.amount_baisa) - num(c.amount_paid_baisa)
                  return (
                    <TableRow key={c.id}>
                      {/* The due date is the row's identity AND its way in, the
                          same way a receipt number opens a payment on the
                          office's register. */}
                      <TableCell numeric>
                        <Link
                          href={`/portal/pay?charge=${c.id}`}
                          className="font-medium text-brand-ink hover:underline"
                        >
                          {formatDate(c.due_date, locale)}
                        </Link>
                      </TableCell>
                      <TableCell money>
                        {formatMoney(outstanding, locale)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={c.status === "overdue" ? "overdue" : "pending"}
                        >
                          {t(`chargeStatus.${c.status}`)}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </section>

        {submissions.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-medium text-foreground">
              {t("submissionsTitle")}
            </h2>
            <Table label={t("submissionsTitle")} minWidth="26rem" surface="plane">
              <TableHeader>
                <TableRow interactive={false}>
                  <TableHead>{t("cols.submitted")}</TableHead>
                  <TableHead money>{t("cols.amount")}</TableHead>
                  <TableHead>{t("cols.status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {submissions.map((s) => (
                  <TableRow key={s.id} interactive={false}>
                    <TableCell numeric>
                      {formatDate(s.submitted_at, locale)}
                      {/* A rejected transfer says WHY, in the row it belongs
                          to — the one thing on this page a tenant has to act
                          on, so it never hides behind a width. */}
                      {s.status === "rejected" && s.rejection_reason && (
                        <span className="block text-xs text-bounced">
                          {t("rejectedReason", { reason: s.rejection_reason })}
                        </span>
                      )}
                    </TableCell>
                    <TableCell money>{formatMoney(s.amount_baisa, locale)}</TableCell>
                    <TableCell>
                      <Badge variant={statusVariant(s.status)}>
                        {t(`submissionStatus.${s.status}`)}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
        )}
      </div>
    </div>
  )
}
