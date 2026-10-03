"use client"

import { useTransition, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { Button } from "@/components/ui/button"
import { StatusChip, type StatusTone } from "@/components/ui/status-chip"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatDate, formatMoney, formatNumber, formatPercent } from "@/lib/format"
import { priceToRent } from "@/lib/sales/pricing"
import type { Locale } from "@/i18n/config"
import type { SaleInstallment, SaleListing, SaleOffer } from "@/lib/sales/data"
import { acceptOffer } from "@/app/(workspace)/(staff)/units/[id]/sales-actions"

import {
  CompleteSaleDialog,
  EditTermsDialog,
  InstallmentBuilderDialog,
  ListForSaleDialog,
  LogOfferDialog,
  RecordPaymentDialog,
} from "./sale-dialogs"

/**
 * The unit's sale tab (step: unit sales, Phase 2), office side only. Rendered by
 * the staff unit page ONLY when the building allows selling and the sale side is
 * deployed; the tenant and owner portals never import it. It draws the listing,
 * the price-to-rent read an investor wants, the offers, the instalment plan and
 * the act of completing the sale, gating each action on the role the server
 * action re-checks: a manager lists, edits terms, saves a plan and completes the
 * sale; a staff member logs and accepts offers and records instalment payments.
 */

const LISTING_TONE: Record<SaleListing["status"], StatusTone> = {
  for_sale: "neutral",
  under_offer: "pending",
  sold: "cleared",
  withdrawn: "neutral",
}

const OFFER_TONE: Record<SaleOffer["status"], StatusTone> = {
  pending: "pending",
  accepted: "cleared",
  rejected: "neutral",
  withdrawn: "neutral",
}

const INSTALLMENT_TONE: Record<SaleInstallment["status"], StatusTone> = {
  due: "pending",
  partially_paid: "pending",
  paid: "cleared",
  waived: "neutral",
}

type Owner = { id: string; nameEn: string; nameAr: string | null }

type Props = {
  unitId: string
  locale: Locale
  canManage: boolean
  canWrite: boolean
  listing: SaleListing | null
  offers: SaleOffer[]
  installments: SaleInstallment[]
  owners: Owner[]
  /** A full year of the unit's current rent, integer baisa (0 when unknown). */
  annualRentBaisa: number
  /** The listing page (0059) draws its own summary; this then shows offers and the plan only. */
  hideSummary?: boolean
  /** Colleagues the closing agent may be picked from when completing (0059). */
  colleagues?: { id: string; label: string }[]
  /** 0064: the unit has been let, so completing its sale asks "keep managing it?" */
  askKeepManaging?: boolean
  /** Where the listing's own page is, for the unit page's summary to link to. */
  listingHref?: string
}

/** The investor's two ratios: how many years of rent the price equals, and the
 *  gross yield. Both cancel the baisa exponent, so they read the same in OMR. */
const PriceToRent = ({
  salePriceBaisa,
  annualRentBaisa,
  locale,
}: {
  salePriceBaisa: number
  annualRentBaisa: number
  locale: Locale
}) => {
  const t = useTranslations("property.sales")
  if (annualRentBaisa <= 0) {
    return <p className="text-sm text-muted-foreground">{t("rentUnknown")}</p>
  }
  const { yearsEquivalent, grossYieldPct } = priceToRent({ salePriceBaisa, annualRentBaisa })
  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="flex flex-col gap-1">
        <span className="text-2xs text-tertiary-foreground">{t("yearsOfRent")}</span>
        <span className="numeric text-xl font-semibold tabular-nums" dir="ltr">
          {t("yearsValue", { years: formatNumber(yearsEquivalent, locale, 1) })}
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-2xs text-tertiary-foreground">{t("grossYield")}</span>
        <span className="numeric text-xl font-semibold tabular-nums" dir="ltr">
          {formatPercent(grossYieldPct, locale, 1)}
        </span>
      </div>
    </div>
  )
}

const AcceptOffer = ({ offerId, unitId }: { offerId: string; unitId: string }) => {
  const t = useTranslations("property.sales")
  const router = useRouter()
  const [pending, start] = useTransition()

  const onAccept = () =>
    start(async () => {
      const result = await acceptOffer(offerId, unitId)
      if (result.ok) {
        toast.success(t("offer.acceptedToast"))
        router.refresh()
        return
      }
      toast.error(
        result.error === "unavailable"
          ? t("errors.unavailable")
          : result.error === "readOnly"
            ? t("errors.readOnly")
            : result.error === "forbidden"
              ? t("errors.forbidden")
              : t("errors.server")
      )
    })

  return (
    <Button type="button" variant="outline" size="sm" onClick={onAccept} loading={pending}>
      {t("offer.accept")}
    </Button>
  )
}

export const UnitSalesSection = ({
  unitId,
  locale,
  canManage,
  canWrite,
  listing,
  offers,
  installments,
  owners,
  annualRentBaisa,
  hideSummary = false,
  colleagues,
  askKeepManaging = false,
  listingHref,
}: Props) => {
  const t = useTranslations("property.sales")

  // No listing yet: the office may open one.
  if (!listing) {
    return (
      <RecordCard as="section">
        <RecordCardHeader title={t("sectionTitle")} />
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">{t("emptyBody")}</p>
          {canManage ? (
            <ListForSaleDialog unitId={unitId} />
          ) : (
            <p className="text-sm text-tertiary-foreground">{t("emptyStaff")}</p>
          )}
        </div>
      </RecordCard>
    )
  }

  const sold = listing.status === "sold"
  const priceBaisa = sold ? listing.soldPriceBaisa ?? listing.askingPriceBaisa : listing.askingPriceBaisa
  const buyer = listing.buyerOwnerId
    ? owners.find((o) => o.id === listing.buyerOwnerId) ?? null
    : null
  const buyerName = buyer ? (locale === "ar" ? buyer.nameAr || buyer.nameEn : buyer.nameEn).trim() : null

  const summaryRows: { label: string; value: ReactNode }[] = [
    {
      label: t("saleNumber"),
      value: (
        <span className="numeric" dir="ltr">
          {listing.saleNumber}
        </span>
      ),
    },
    {
      label: sold ? t("soldPrice") : t("askingPrice"),
      value: (
        <span className="numeric font-medium" dir="ltr">
          {formatMoney(priceBaisa, locale)}
        </span>
      ),
    },
  ]
  if (sold) {
    summaryRows.push({
      label: t("soldOn"),
      value: (
        <span className="numeric" dir="ltr">
          {formatDate(listing.soldAt, locale)}
        </span>
      ),
    })
    summaryRows.push({ label: t("buyer"), value: buyerName ?? t("buyerNotRecorded") })
  }
  if (listing.agentName) summaryRows.push({ label: t("agent"), value: listing.agentName })
  if (listing.agentPhone) {
    summaryRows.push({
      label: t("agentPhone"),
      value: (
        <span className="numeric" dir="ltr">
          {listing.agentPhone}
        </span>
      ),
    })
  }
  if (listing.commissionPercent != null) {
    summaryRows.push({
      label: t("commission"),
      value: (
        <span className="numeric" dir="ltr">
          {formatPercent(listing.commissionPercent, locale, 2)}
        </span>
      ),
    })
  }

  return (
    <div className="flex flex-col gap-3">
      {/* ── the listing / settled summary ─────────────────────────────────── */}
      {!hideSummary && (
      <RecordCard as="section">
        <RecordCardHeader
          title={t("sectionTitle")}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <StatusChip
                status={LISTING_TONE[listing.status]}
                label={t(`listingStatus.${listing.status}`)}
              />
              {listingHref && (
                <Button asChild variant="outline" size="sm">
                  <a href={listingHref}>{t("openListing")}</a>
                </Button>
              )}
              {!sold && canManage && (
                <>
                  <EditTermsDialog
                    listingId={listing.id}
                    unitId={unitId}
                    defaults={{
                      askingPriceBaisa: listing.askingPriceBaisa,
                      agentName: listing.agentName,
                      agentPhone: listing.agentPhone,
                      commissionPercent: listing.commissionPercent,
                      notes: listing.notes,
                    }}
                  />
                  <CompleteSaleDialog
                    listingId={listing.id}
                    unitId={unitId}
                    askingPriceBaisa={listing.askingPriceBaisa}
                    owners={owners}
                    colleagues={colleagues}
                    askKeepManaging={askKeepManaging}
                    locale={locale}
                  />
                </>
              )}
            </div>
          }
        />

        <dl className="flex flex-col text-sm">
          {summaryRows.map((row) => (
            <div
              key={row.label}
              className="flex justify-between gap-4 border-t border-hairline py-2.5 first:border-0 first:pt-0"
            >
              <dt className="text-tertiary-foreground">{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-1 border-t border-hairline pt-3">
          <PriceToRent
            salePriceBaisa={priceBaisa}
            annualRentBaisa={annualRentBaisa}
            locale={locale}
          />
        </div>
      </RecordCard>
      )}

      {/* ── offers ────────────────────────────────────────────────────────── */}
      <RecordCard as="section">
        <RecordCardHeader
          title={t("offersTitle")}
          action={
            !sold && canWrite ? (
              <LogOfferDialog listingId={listing.id} unitId={unitId} />
            ) : undefined
          }
        />
        {offers.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("offersEmpty")}</p>
        ) : (
          <ul className="flex flex-col">
            {offers.map((o) => (
              <li
                key={o.id}
                className="flex items-center justify-between gap-3 border-t border-hairline py-2.5 text-sm first:border-0 first:pt-0 last:pb-0"
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="numeric font-medium" dir="ltr">
                    {formatMoney(o.offerAmountBaisa, locale)}
                  </span>
                  <span className="numeric text-2xs text-tertiary-foreground">
                    {formatDate(o.offeredAt, locale)}
                    {o.buyerName ? ` · ${o.buyerName}` : ""}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <StatusChip status={OFFER_TONE[o.status]} label={t(`offerStatus.${o.status}`)} />
                  {!sold && canWrite && o.status === "pending" && (
                    <AcceptOffer offerId={o.id} unitId={unitId} />
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </RecordCard>

      {/* ── the instalment plan ───────────────────────────────────────────── */}
      <RecordCard as="section">
        <RecordCardHeader
          title={t("planTitle")}
          action={
            !sold && canManage ? (
              <InstallmentBuilderDialog
                listingId={listing.id}
                unitId={unitId}
                askingPriceBaisa={listing.askingPriceBaisa}
                locale={locale}
                hasPlan={installments.length > 0}
              />
            ) : undefined
          }
        />
        {installments.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("planEmpty")}</p>
        ) : (
          <Table label={t("planTitle")} minWidth="32rem" surface="plane">
            <TableHeader>
              <TableRow interactive={false}>
                <TableHead>{t("seq")}</TableHead>
                <TableHead>{t("dueDate")}</TableHead>
                <TableHead money>{t("amount")}</TableHead>
                <TableHead money>{t("paid")}</TableHead>
                <TableHead>{t("status")}</TableHead>
                {canWrite && <TableHead>{t("rowAction")}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {installments.map((i) => {
                const outstanding = Math.max(0, i.amountBaisa - i.amountPaidBaisa)
                return (
                  <TableRow key={i.id} interactive={false}>
                    <TableCell numeric>{i.seq}</TableCell>
                    <TableCell numeric>{formatDate(i.dueDate, locale)}</TableCell>
                    <TableCell money>{formatMoney(i.amountBaisa, locale)}</TableCell>
                    <TableCell money>{formatMoney(i.amountPaidBaisa, locale)}</TableCell>
                    <TableCell>
                      <StatusChip
                        status={INSTALLMENT_TONE[i.status]}
                        label={t(`installmentStatus.${i.status}`)}
                      />
                    </TableCell>
                    {canWrite && (
                      <TableCell>
                        {i.status !== "paid" && i.status !== "waived" && (
                          <RecordPaymentDialog
                            installmentId={i.id}
                            unitId={unitId}
                            outstandingBaisa={outstanding}
                          />
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </RecordCard>
    </div>
  )
}
