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

export const PayoutsTable = async ({
  payouts,
  locale,
}: {
  payouts: PartnerPortal["payouts"]
  locale: Locale
}) => {
  const t = await getTranslations("partners.dashboard.payouts")

  return (
    <Table label={t("title")} surface="plane">
      <TableHeader>
        <TableRow interactive={false}>
          <TableHead className="sm:w-44">{t("date")}</TableHead>
          <TableHead money className="sm:w-44">
            {t("amount")}
          </TableHead>
          <TableHead className="max-sm:hidden sm:w-44">{t("method")}</TableHead>
          <TableHead>{t("reference")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {payouts.map((payout) => (
          <TableRow key={payout.id} interactive={false}>
            <TableCell nowrap>{formatDate(payout.paid_at, locale)}</TableCell>
            <TableCell money>{formatMoney(payout.amount_baisa, locale)}</TableCell>
            <TableCell muted className="max-sm:hidden">
              {t(`methods.${payout.method}`)}
            </TableCell>
            <TableCell muted className="w-full max-w-0">
              <span dir="ltr" className="block truncate" title={payout.reference ?? undefined}>
                {payout.reference ?? "—"}
              </span>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
