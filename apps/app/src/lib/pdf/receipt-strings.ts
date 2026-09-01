import { createTranslator } from "next-intl"

import type { Locale } from "@/i18n/config"

import type { ReceiptPdfData } from "./receipt-data"

/**
 * The whole message tree for one locale, imported from messages/{locale}.json.
 * The receipt is issued in the tenant's language (§8.5), independent of the
 * viewer's own preference, so the route loads the tree directly rather than
 * going through getTranslations (which always resolves the viewer's locale).
 */
export type Messages = Record<string, unknown>

type LooseTranslator = ((key: string, values?: Record<string, string | number>) => string) & {
  raw: (key: string) => unknown
}

/**
 * Every translation-dependent string the receipt prints, resolved through
 * next-intl here so the document component stays a pure function of plain data
 * (§14 rule 3: all user-facing text through i18n, including PDFs). Money, dates
 * and names are left to the component, which formats them through lib/format so
 * numerals stay Western and money is never re-derived from a float.
 */
export type ReceiptPdfStrings = {
  documentTitle: string
  documentSubtitle: string
  receiptNo: string
  issued: string
  receivedWithThanks: string
  from: {
    heading: string
    tenant: string
    contract: string
    building: string
    unit: string
  }
  details: {
    heading: string
    amount: string
    method: string
    methodValue: string
    reference: string
    receivedOn: string
    receivedBy: string
    settled: string
    dueDate: string
    to: string
  }
  officeCr: string
  officeVat: string
  footer: {
    poweredBy: string
    pageLabel: (n: number, total: number) => string
  }
}

export const buildReceiptPdfStrings = (
  locale: Locale,
  messages: Messages,
  data: ReceiptPdfData
): ReceiptPdfStrings => {
  const t = createTranslator({
    locale,
    messages,
    namespace: "property.payments.receipt",
  }) as unknown as LooseTranslator

  return {
    documentTitle: t("documentTitle"),
    documentSubtitle: t("documentSubtitle"),
    receiptNo: t("receiptNo"),
    issued: t("issued"),
    receivedWithThanks: t("receivedWithThanks"),
    from: {
      heading: t("from.heading"),
      tenant: t("from.tenant"),
      contract: t("from.contract"),
      building: t("from.building"),
      unit: t("from.unit"),
    },
    details: {
      heading: t("details.heading"),
      amount: t("details.amount"),
      method: t("details.method"),
      // methods.${enum}: cash | cheque | bank_transfer | card | online
      methodValue: t(`methods.${data.method}`),
      reference: t("details.reference"),
      receivedOn: t("details.receivedOn"),
      receivedBy: t("details.receivedBy"),
      settled: t("details.settled"),
      dueDate: t("details.dueDate"),
      to: t("details.to"),
    },
    officeCr: t("officeCr"),
    officeVat: t("officeVat"),
    footer: {
      poweredBy: t("footer.poweredBy"),
      pageLabel: (n: number, total: number) =>
        t("footer.page", { n: String(n), total: String(total) }),
    },
  }
}
