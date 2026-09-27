import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"

import {
  approveCommission,
  recordPayout,
  setAffiliateStatus,
  setCommissionNet,
  voidCommission,
  voidReferral,
} from "@/components/admin/affiliate-actions"
import { NetDialog, PayoutDialog } from "@/components/admin/affiliate-dialogs"
import { ReasonDialog } from "@/components/admin/reason-dialog"
import { PageHeader } from "@/components/shared/page-header"
import { Badge } from "@/components/ui/badge"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { getAffiliateDetail, type AdminCommission } from "@/lib/admin-affiliates"
import { formatBaisa, formatDate, formatMoney } from "@/lib/format"

const th = "border-b border-border px-3 py-2 text-start text-xs font-semibold text-muted-foreground"
const td = "border-b border-border px-3 py-2.5 align-top"

const COMMISSION_TONE: Record<AdminCommission["status"], "pending" | "cleared" | "outline" | "bounced"> = {
  pending: "pending",
  eligible: "cleared",
  paid: "outline",
  void: "bounced",
}

/**
 * One partner, whole (0047): identity and payout details in full (Lucent pays
 * them), every referral with the office it became, what that office's payment
 * actually netted and the commission calculated from it, and the acts —
 * approve early, void, correct the net, record a payout, suspend. Each asks
 * for a reason, and each reason lands in the trail at the foot of the page.
 */
export default async function AdminAffiliatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [locale, t, detail] = await Promise.all([
    resolveLocale() as Promise<Locale>,
    getTranslations("admin.affiliates"),
    getAffiliateDetail(id),
  ])
  if (!detail) notFound()
  const { affiliate, referrals, payouts, events } = detail

  const ready = referrals.flatMap((r) =>
    r.commission && r.commission.status === "eligible"
      ? [
          {
            id: r.commission.id,
            label: [r.first_name, r.office ?? r.org_name].filter(Boolean).join(" · ") || "—",
            amount: formatMoney(r.commission.amount_baisa, locale),
          },
        ]
      : []
  )

  const actionLabels = {
    reasonLabel: t("reason"),
    reasonPlaceholder: t("reasonPlaceholder"),
  }

  return (
    <>
      <PageHeader
        title={affiliate.full_name}
        description={`${t("code")} ${affiliate.code} · ${t("since")} ${formatDate(affiliate.created_at, locale)}`}
      />

      <div className="flex flex-col gap-8">
        <section className="grid gap-4 rounded-card bg-card p-5 text-sm md:grid-cols-3">
          <div className="flex flex-col gap-1">
            <span className="label-caps text-muted-foreground">{t("contact")}</span>
            <span dir="ltr">{affiliate.email}</span>
            <span dir="ltr">{affiliate.phone}</span>
            <span className="text-xs text-muted-foreground">
              {affiliate.email_verified_at ? t("verifiedOn", { date: formatDate(affiliate.email_verified_at, locale) }) : t("unverified")}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="label-caps text-muted-foreground">{t("payoutDetails")}</span>
            <span>{affiliate.bank_name}</span>
            <span className="numeric" dir="ltr">{affiliate.iban}</span>
            <span className="text-xs text-muted-foreground" dir="ltr">
              {t("idNumber")}: {affiliate.id_number}
            </span>
          </div>
          <div className="flex flex-col items-start gap-2">
            <span className="label-caps text-muted-foreground">{t("status")}</span>
            <Badge variant={affiliate.status === "active" ? "outline" : "overdue"}>
              {t(`statuses.${affiliate.status}`)}
            </Badge>
            <ReasonDialog
              triggerLabel={affiliate.status === "active" ? t("suspend") : t("reactivate")}
              title={affiliate.status === "active" ? t("suspendTitle") : t("reactivateTitle")}
              body={affiliate.status === "active" ? t("suspendBody") : t("reactivateBody")}
              confirmLabel={affiliate.status === "active" ? t("suspend") : t("reactivate")}
              confirmVariant={affiliate.status === "active" ? "destructive" : "default"}
              {...actionLabels}
              action={setAffiliateStatus.bind(null, affiliate.id, affiliate.status === "active" ? "suspended" : "active")}
            />
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="heading text-base">{t("referralsTitle")}</h2>
              <p className="pt-1 text-sm text-muted-foreground">
                {t("referralsSummary", { clicks: detail.clicks, count: referrals.length })}
              </p>
            </div>
            <PayoutDialog
              triggerLabel={t("recordPayout")}
              commissions={ready}
              labels={{
                title: t("recordPayout"),
                body: t("payoutBody", { iban: affiliate.iban }),
                method: t("method"),
                methods: {
                  bank_transfer: t("methods.bank_transfer"),
                  cash: t("methods.cash"),
                  other: t("methods.other"),
                },
                reference: t("reference"),
                reason: t("reason"),
                total: t("selected"),
              }}
              action={recordPayout.bind(null, affiliate.id)}
            />
          </div>

          {referrals.length === 0 ? (
            <p className="rounded-card bg-card px-4 py-6 text-sm text-muted-foreground">{t("noReferrals")}</p>
          ) : (
            <div className="overflow-hidden rounded-card bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className={th}>{t("client")}</th>
                    <th className={th}>{t("referralState")}</th>
                    <th className={`${th} text-end`}>{t("netReceived")}</th>
                    <th className={`${th} text-end`}>{t("commission")}</th>
                    <th className={th} />
                  </tr>
                </thead>
                <tbody>
                  {referrals.map((r) => {
                    const c = r.commission
                    return (
                      <tr key={r.id}>
                        <td className={td}>
                          <div className="font-medium">
                            {r.org_id ? (
                              <Link href={`/admin/organizations/${r.org_id}`} className="hover:underline">
                                {r.org_name ?? r.office}
                              </Link>
                            ) : (
                              (r.office ?? "—")
                            )}
                          </div>
                          <div className="text-xs text-muted-foreground" dir="ltr">
                            {[r.first_name, r.prospect_email, r.prospect_phone].filter(Boolean).join(" · ")}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {formatDate(r.signed_up_at, locale)} · {t(`sources.${r.source}`)}
                          </div>
                        </td>
                        <td className={td}>
                          <span className="flex flex-wrap gap-1">
                            <Badge variant={r.status === "void" ? "bounced" : r.status === "converted" ? "cleared" : "outline"}>
                              {t(`referralStatuses.${r.status}`)}
                            </Badge>
                            {r.flags.map((flag) => (
                              <Badge key={flag} variant="overdue">
                                {t(`flags.${flag}`)}
                              </Badge>
                            ))}
                          </span>
                          {r.void_reason ? <div className="pt-1 text-xs text-muted-foreground">{r.void_reason}</div> : null}
                        </td>
                        <td className={`${td} numeric text-end`} dir="ltr">
                          {c ? (
                            <>
                              <div>{formatMoney(c.net_baisa, locale)}</div>
                              <div className="text-xs text-muted-foreground">
                                {t("grossOf", { amount: formatBaisa(c.gross_baisa) })}
                                {c.provider ? ` · ${c.provider}` : ""}
                                {c.net_is_estimate ? ` · ${t("estimate")}` : ""}
                              </div>
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className={`${td} text-end`}>
                          {c ? (
                            <>
                              <div className="numeric font-medium" dir="ltr">
                                {formatMoney(c.amount_baisa, locale)}
                              </div>
                              <div className="pt-1">
                                <Badge variant={COMMISSION_TONE[c.status]}>{t(`commissionStatuses.${c.status}`)}</Badge>
                              </div>
                              <div className="pt-1 text-xs text-muted-foreground">
                                {c.status === "paid" && c.paid_at
                                  ? t("paidOn", { date: formatDate(c.paid_at, locale) })
                                  : t("payableFrom", { date: formatDate(c.eligible_at, locale) })}
                              </div>
                            </>
                          ) : (
                            <span className="text-xs text-muted-foreground">{t("noCommission")}</span>
                          )}
                        </td>
                        <td className={`${td} text-end`}>
                          <div className="flex flex-col items-end gap-1">
                            {c && c.status === "pending" ? (
                              <ReasonDialog
                                triggerLabel={t("approve")}
                                triggerVariant="ghost"
                                title={t("approveTitle")}
                                body={t("approveBody")}
                                confirmLabel={t("approve")}
                                {...actionLabels}
                                action={approveCommission.bind(null, affiliate.id, c.id)}
                              />
                            ) : null}
                            {c && (c.status === "pending" || c.status === "eligible") ? (
                              <>
                                <NetDialog
                                  triggerLabel={t("setNet")}
                                  currentNetOmr={formatBaisa(c.net_baisa).replace(/,/g, "")}
                                  grossOmr={formatBaisa(c.gross_baisa)}
                                  labels={{
                                    title: t("setNet"),
                                    body: t("setNetBody"),
                                    net: t("netReceived"),
                                    reason: t("reason"),
                                  }}
                                  action={setCommissionNet.bind(null, affiliate.id, c.id)}
                                />
                                <ReasonDialog
                                  triggerLabel={t("voidCommission")}
                                  triggerVariant="ghost"
                                  title={t("voidCommissionTitle")}
                                  body={t("voidCommissionBody")}
                                  confirmLabel={t("voidCommission")}
                                  confirmVariant="destructive"
                                  {...actionLabels}
                                  action={voidCommission.bind(null, affiliate.id, c.id)}
                                />
                              </>
                            ) : null}
                            {r.status !== "void" && (!c || c.status !== "paid") ? (
                              <ReasonDialog
                                triggerLabel={t("voidReferral")}
                                triggerVariant="ghost"
                                title={t("voidReferralTitle")}
                                body={t("voidReferralBody")}
                                confirmLabel={t("voidReferral")}
                                confirmVariant="destructive"
                                {...actionLabels}
                                action={voidReferral.bind(null, affiliate.id, r.id)}
                              />
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="heading text-base">{t("payoutsTitle")}</h2>
          {payouts.length === 0 ? (
            <p className="rounded-card bg-card px-4 py-6 text-sm text-muted-foreground">{t("noPayouts")}</p>
          ) : (
            <div className="overflow-hidden rounded-card bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className={th}>{t("date")}</th>
                    <th className={`${th} text-end`}>{t("amount")}</th>
                    <th className={th}>{t("method")}</th>
                    <th className={th}>{t("reference")}</th>
                    <th className={th}>{t("reason")}</th>
                  </tr>
                </thead>
                <tbody>
                  {payouts.map((p) => (
                    <tr key={p.id}>
                      <td className={td}>{formatDate(p.paid_at, locale)}</td>
                      <td className={`${td} numeric text-end`} dir="ltr">{formatMoney(p.amount_baisa, locale)}</td>
                      <td className={td}>{t(`methods.${p.method}`)}</td>
                      <td className={td} dir="ltr">{p.reference ?? "—"}</td>
                      <td className={`${td} text-muted-foreground`}>{p.note ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="heading text-base">{t("trailTitle")}</h2>
          <ol className="flex flex-col gap-2 rounded-card bg-card p-5 text-sm">
            {events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-hairline pb-2 last:border-0 last:pb-0">
                <span>
                  <span className="numeric font-medium" dir="ltr">{e.action}</span>
                  {e.reason ? <span className="text-muted-foreground"> — {e.reason}</span> : null}
                  <span className="text-xs text-muted-foreground"> · {e.actor_id ? t("byAdmin") : t("bySystem")}</span>
                </span>
                <span className="text-xs text-muted-foreground">{formatDate(e.created_at, locale)}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  )
}
