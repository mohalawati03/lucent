import { createTranslator } from "next-intl"

import type { Locale } from "@/i18n/config"

/**
 * Every translation-dependent string the subscription invoice prints, resolved
 * through next-intl here so the document component stays a pure function of plain
 * data (§14 rule 3: all user-facing text through i18n, including PDFs). The
 * invoice is issued in the CLIENT's language, so the route loads that language's
 * message tree directly rather than the viewer's. Money, dates, unit counts and
 * product names formatting is left to the component / lib/format so numerals stay
 * Western and money is never re-derived from a float.
 */
export type Messages = Record<string, unknown>

type LooseTranslator = ((key: string, values?: Record<string, string | number>) => string) & {
  raw: (key: string) => unknown
}

export type InvoicePdfStrings = {
  documentTitle: string
  documentSubtitle: string
  issuer: { name: string; tagline: string; contact: string }
  invoiceNo: string
  issued: string
  due: string
  period: string
  billedTo: string
  crNo: string
  vatNo: string
  columns: { product: string; period: string; amount: string }
  /** 0071: the line names the plan and the cycle — nothing is counted. */
  planLabel: (plan: "sales" | "rental", cycle: "monthly" | "annual" | null) => string
  totals: { subtotal: string; discount: string; tax: string; total: string }
  vatNote: string
  statusLabel: (status: string) => string
  productLabel: (product: string) => string
  footer: {
    poweredBy: string
    pageLabel: (n: number, total: number) => string
  }
}

export const buildInvoicePdfStrings = (locale: Locale, messages: Messages): InvoicePdfStrings => {
  const t = createTranslator({
    locale,
    messages,
    namespace: "billing.invoice",
  }) as unknown as LooseTranslator

  return {
    documentTitle: t("documentTitle"),
    documentSubtitle: t("documentSubtitle"),
    issuer: {
      name: t("issuer.name"),
      tagline: t("issuer.tagline"),
      contact: t("issuer.contact"),
    },
    invoiceNo: t("invoiceNo"),
    issued: t("issued"),
    due: t("due"),
    period: t("period"),
    billedTo: t("billedTo"),
    crNo: t("crNo"),
    vatNo: t("vatNo"),
    columns: {
      product: t("columns.product"),
      period: t("columns.period"),
      amount: t("columns.amount"),
    },
    planLabel: (plan, cycle) => (cycle ? `${t(`plans.${plan}`)} · ${t(`cycles.${cycle}`)}` : t(`plans.${plan}`)),
    totals: {
      subtotal: t("totals.subtotal"),
      discount: t("totals.discount"),
      tax: t("totals.tax"),
      total: t("totals.total"),
    },
    vatNote: t("vatNote"),
    // statuses.${enum}: draft | sent | paid | overdue | void
    statusLabel: (status: string) => t(`statuses.${status}`),
    // products.${enum}: property | school | daycare | gym | dental | retail | furniture | training
    productLabel: (product: string) => t(`products.${product}`),
    footer: {
      poweredBy: t("footer.poweredBy"),
      pageLabel: (n: number, total: number) =>
        t("footer.page", { n: String(n), total: String(total) }),
    },
  }
}
