import { getTranslations } from "next-intl/server"

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { StatusChip, type StatusTone } from "@/components/ui/status-chip"
import type { Locale } from "@/i18n/config"
import { formatDate, formatMoney } from "@/lib/format"
import type { PartnerPortal, PartnerStatus } from "@/lib/partners"

const TONE: Record<PartnerStatus, StatusTone> = {
  pending: "pending",
  ready: "cleared",
  paid: "neutral",
  void: "bounced",
}

/**
 * THE PARTNER'S REGISTERS, as the office's own (ui/table): hairline rows, the
 * name at the inline start in the product's ink with its office beneath it in
 * the quiet line, status as the house chip, money to the inline end with
 * tabular figures. Rows lead nowhere (a partner sees masked referrals, not
 * records), so they are static — no hover wash promising a destination.
 *
 * `inCard` draws the table flat inside a dashboard card (the card is the
 * surface); without it the table stands on the canvas as its own plane, the
 * way a collection page's table does.
 */
export const ReferralsTable = async ({
  referrals,
  locale,
  inCard = false,
}: {
  referrals: PartnerPortal["referrals"]
  locale: Locale
  inCard?: boolean
}) => {
  const t = await getTranslations("partners.dashboard")

  return (
    <Table
      label={t("referrals.title")}
      surface="plane"
      scroller={!inCard}
    >
      <TableHeader>
        <TableRow interactive={false}>
          <TableHead>{t("referrals.client")}</TableHead>
          <TableHead className="max-sm:hidden sm:w-36">{t("referrals.signedUp")}</TableHead>
          {/* below sm the chip rides under the name instead (see the row) */}
          <TableHead className="max-sm:hidden sm:w-40">{t("referrals.status")}</TableHead>
          <TableHead money className="md:w-36">
            {t("referrals.commission")}
          </TableHead>
          <TableHead money className="max-md:hidden md:w-36">
            {t("referrals.eligible")}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {referrals.map((referral) => (
          <TableRow key={referral.id} interactive={false}>
            {/* w-full + max-w-0: the name column takes what the others leave
                and truncates inside it, rather than widening the table past
                the card on a phone (ui/table has no fixed layout of its own). */}
            <TableCell className="w-full max-w-0">
              <span
                dir="auto"
                className="block truncate font-medium text-foreground"
                title={referral.first_name ?? undefined}
              >
                {referral.first_name ?? "—"}
              </span>
              {referral.office && (
                <span
                  dir="auto"
                  title={referral.office}
                  className="block truncate text-xs text-muted-foreground"
                >
                  {referral.office}
                </span>
              )}
              <span className="mt-1.5 flex sm:hidden">
                <StatusChip status={TONE[referral.status]} label={t(`status.${referral.status}`)} />
              </span>
            </TableCell>
            <TableCell muted nowrap className="max-sm:hidden">
              {formatDate(referral.signed_up_at, locale)}
            </TableCell>
            <TableCell className="max-sm:hidden">
              <StatusChip status={TONE[referral.status]} label={t(`status.${referral.status}`)} />
            </TableCell>
            <TableCell money>
              {referral.commission_baisa === null ? "—" : formatMoney(referral.commission_baisa, locale)}
            </TableCell>
            <TableCell money muted className="max-md:hidden">
              {referral.eligible_at ? formatDate(referral.eligible_at, locale) : "—"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/**
 * What Lucent has paid, one row per bank transfer — and, since 0049, WHICH
 * clients each transfer paid (founder, 2026-09-28). The programme pays 50 OMR
 * once per client (0072), so a transfer that settles two clients at once is
 * rightly more than 50; listing the clients under it, each with their own
 * commission, is what keeps such a row from reading as an overpayment.
 */
export const PayoutsTable = async ({
  payouts,
  referrals,
  locale,
}: {
  payouts: PartnerPortal["payouts"]
  referrals: PartnerPortal["referrals"]
  locale: Locale
}) => {
  const t = await getTranslations("partners.dashboard.payouts")

  const coveredBy = new Map<string, PartnerPortal["referrals"]>()
  for (const referral of referrals) {
    if (!referral.payout_id) continue
    coveredBy.set(referral.payout_id, [...(coveredBy.get(referral.payout_id) ?? []), referral])
  }

  return (
    <Table label={t("title")} surface="plane">
      <TableHeader>
        <TableRow interactive={false}>
          {/* below sm the date rides under the clients (see the row), so the
              names keep the width a phone has to give */}
          <TableHead className="max-sm:hidden sm:w-36">{t("date")}</TableHead>
          <TableHead>{t("clients")}</TableHead>
          <TableHead className="max-md:hidden md:w-36">{t("method")}</TableHead>
          <TableHead className="max-lg:hidden lg:w-40">{t("reference")}</TableHead>
          <TableHead money className="sm:w-36">
            {t("amount")}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {payouts.map((payout) => {
          const covered = coveredBy.get(payout.id) ?? []
          return (
            <TableRow key={payout.id} interactive={false}>
              <TableCell nowrap className="align-top max-sm:hidden">
                {formatDate(payout.paid_at, locale)}
                {/* below lg the reference column steps out; it rides here */}
                {payout.reference && (
                  <span dir="ltr" className="block text-xs text-muted-foreground lg:hidden">
                    {payout.reference}
                  </span>
                )}
              </TableCell>
              {/* w-full + max-w-0: the clients take what the other columns
                  leave, and each line truncates inside it. */}
              <TableCell className="w-full max-w-0 align-top">
                {covered.length === 0 ? (
                  <span className="text-muted-foreground">—</span>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {covered.map((referral) => (
                      <li key={referral.id} className="flex min-w-0 items-baseline gap-2">
                        <span dir="auto" className="min-w-0 truncate">
                          <span className="font-medium text-foreground">{referral.first_name ?? "—"}</span>
                          {referral.office && (
                            <span className="text-muted-foreground"> · {referral.office}</span>
                          )}
                        </span>
                        {/* each client's own share of the transfer, only when
                            there is more than one to tell apart */}
                        {covered.length > 1 && referral.commission_baisa !== null && (
                          <span className="numeric ms-auto shrink-0 text-xs text-muted-foreground tabular-nums" dir="ltr">
                            {formatMoney(referral.commission_baisa, locale)}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <span className="mt-1 block text-xs text-muted-foreground sm:hidden">
                  {formatDate(payout.paid_at, locale)}
                  {payout.reference && (
                    <>
                      {" · "}
                      <span dir="ltr">{payout.reference}</span>
                    </>
                  )}
                </span>
              </TableCell>
              <TableCell muted nowrap className="max-md:hidden align-top">
                {t(`methods.${payout.method}`)}
              </TableCell>
              <TableCell muted className="max-lg:hidden align-top">
                <span dir="ltr" className="block truncate" title={payout.reference ?? undefined}>
                  {payout.reference ?? "—"}
                </span>
              </TableCell>
              <TableCell money className="align-top">
                {formatMoney(payout.amount_baisa, locale)}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
