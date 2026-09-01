import type { Locale } from "@/i18n/config"

/**
 * The public shared-view copy (§8.15), read for the language the page RESOLVED
 * to — the office chose one when it minted the link, and the reader may say
 * otherwise on the page itself. Loaded from the message file directly, the way
 * the receipt and statement PDF routes do, so the page never depends on the
 * request-scoped intl provider (whose locale follows the viewer, who here is
 * signed into nothing).
 *
 * THE ENDONYMS ARE BORROWED, NOT RESTATED. The language switch on the public
 * page names each language in its own script, and those two words already
 * exist as pdfOptions.english / pdfOptions.arabic — the same pair every
 * download popover in the workspace shows. This file already imports the whole
 * message file, so it reads them from there rather than adding a second
 * spelling under share.public that could drift from the first.
 */
export type PublicShareStrings = {
  /** Borrowed from pdfOptions; see the note above. */
  language: { label: string; en: string; ar: string }
  download: string
  expiredTitle: string
  expiredBody: string
  busyTitle: string
  busyBody: string
  poweredBy: string
  documentTitle: string
  receipt: {
    title: string
    amount: string
    method: string
    date: string
    receiptNo: string
    tenant: string
    unit: string
    contract: string
    methods: Record<string, string>
  }
  statement: {
    title: string
    preparedFor: string
    period: string
    collected: string
    ownerExpenses: string
    managementFee: string
    net: string
    outstanding: string
    combined: string
    note: string
  }
}

export const loadPublicShareStrings = async (
  locale: Locale
): Promise<PublicShareStrings> => {
  const messages = (await import(`../../../messages/${locale}.json`)).default as {
    share: { public: Omit<PublicShareStrings, "language"> }
    pdfOptions: { language: string; english: string; arabic: string }
  }
  return {
    ...messages.share.public,
    language: {
      label: messages.pdfOptions.language,
      en: messages.pdfOptions.english,
      ar: messages.pdfOptions.arabic,
    },
  }
}
