import { createTranslator } from "next-intl"

import type { Locale } from "@/i18n/config"

import type { ContractPdfData } from "./contract-data"

/**
 * The whole message tree for one locale, as imported from messages/{locale}.json.
 * The PDF route loads it directly rather than going through getTranslations,
 * because the document can be requested in either language independent of the
 * viewer's own preference, and the request config always resolves the viewer's.
 */
export type Messages = Record<string, unknown>

/**
 * A translator read with runtime-built keys (frequency.${freq}, the status and
 * type enums). createTranslator types keys against the message tree; the PDF
 * composes some keys from data, so it reads through this looser shape.
 */
type LooseTranslator = ((key: string, values?: Record<string, string | number>) => string) & {
  raw: (key: string) => unknown
}

/**
 * Every translation-dependent string the contract PDF prints, resolved through
 * next-intl here so the document component stays a pure function of plain data
 * (§14 rule 3: all user-facing text through i18n, including PDFs). Values that
 * are only formatted data, dates, money, names, unit numbers, are left to the
 * component, which formats them through lib/format so numerals stay Western and
 * money is never re-derived from a float.
 */
export type ContractPdfStrings = {
  documentTitle: string
  documentSubtitle: string
  templateNotice: string
  contractNo: string
  statusLabel: string
  statusValue: string
  issued: string
  parties: {
    heading: string
    firstParty: string
    secondParty: string
    name: string
    cr: string
    vat: string
    phone: string
    email: string
    address: string
    civilId: string
    passport: string
    nationality: string
  }
  property: {
    heading: string
    building: string
    unit: string
    floor: string
    type: string
    typeValue: string
    area: string
    areaLabel: (n: number) => string
    address: string
  }
  term: {
    heading: string
    start: string
    end: string
    duration: string
    durationValue: string
  }
  financial: {
    heading: string
    rent: string
    perMonth: string
    frequency: string
    frequencyValue: string
    deposit: string
    depositHeld: string
    depositReturned: string
  }
  schedule: {
    heading: string
    no: string
    period: string
    dueDate: string
    amount: string
    cheque: string
    to: string
    total: string
    empty: string
  }
  attestation: {
    heading: string
    statusText: string
    number: string
  }
  clauses: {
    heading: string
    items: string[]
  }
  signatures: {
    heading: string
    firstParty: string
    secondParty: string
    signature: string
    date: string
  }
  footer: {
    poweredBy: string
    pageLabel: (n: number, total: number) => string
  }
}

const MS_PER_DAY = 86_400_000
const DAYS_PER_MONTH = 30.4375

/** Whole months across the term, rounded from the day span. A tenancy is at
 *  least one month, so the count never falls to zero on a short lease. */
const monthsBetween = (startIso: string, endIso: string): number => {
  const start = new Date(startIso).getTime()
  const end = new Date(endIso).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 1
  return Math.max(1, Math.round((end - start) / MS_PER_DAY / DAYS_PER_MONTH))
}

export const buildContractPdfStrings = (
  locale: Locale,
  messages: Messages,
  data: ContractPdfData
): ContractPdfStrings => {
  const t = createTranslator({
    locale,
    messages,
    namespace: "property.contracts.pdf",
  }) as unknown as LooseTranslator
  const tStatus = createTranslator({
    locale,
    messages,
    namespace: "property.contractStatus",
  }) as unknown as LooseTranslator
  const tType = createTranslator({
    locale,
    messages,
    namespace: "property.units.type",
  }) as unknown as LooseTranslator

  const months = monthsBetween(data.startDate, data.endDate)
  // The count is placed through the message as {n}; passing a plain string keeps
  // the numeral Western even in Arabic, where ICU's # would localise it.
  // A short stay (#9) states its booked hours/days/weeks instead of months.
  const shortUnit: Record<string, string> = {
    hourly: "hours",
    daily: "days",
    weekly: "weeks",
  }
  const unit = shortUnit[data.paymentFrequency]
  const count = data.termCount ?? 0
  const durationValue =
    unit && data.termCount != null
      ? count === 1
        ? t(`term.${unit}One`, { n: String(count) })
        : t(`term.${unit}Other`, { n: String(count) })
      : months === 1
        ? t("term.monthsOne", { n: String(months) })
        : t("term.monthsOther", { n: String(months) })

  return {
    documentTitle: t("documentTitle"),
    documentSubtitle: t("documentSubtitle"),
    templateNotice: t("templateNotice"),
    contractNo: t("contractNo"),
    statusLabel: t("statusLabel"),
    statusValue: tStatus(data.status),
    issued: t("issued"),
    parties: {
      heading: t("parties.heading"),
      firstParty: t("parties.firstParty"),
      secondParty: t("parties.secondParty"),
      name: t("parties.name"),
      cr: t("parties.cr"),
      vat: t("parties.vat"),
      phone: t("parties.phone"),
      email: t("parties.email"),
      address: t("parties.address"),
      civilId: t("parties.civilId"),
      passport: t("parties.passport"),
      nationality: t("parties.nationality"),
    },
    property: {
      heading: t("property.heading"),
      building: t("property.building"),
      unit: t("property.unit"),
      floor: t("property.floor"),
      type: t("property.type"),
      typeValue: data.unit ? tType(data.unit.type) : "",
      area: t("property.area"),
      areaLabel: (n: number) => t("property.areaValue", { n: String(n) }),
      address: t("property.address"),
    },
    term: {
      heading: t("term.heading"),
      start: t("term.start"),
      end: t("term.end"),
      duration: t("term.duration"),
      durationValue,
    },
    financial: {
      heading: t("financial.heading"),
      rent: t("financial.rent"),
      // The suffix printed after the rent figure: "per month" for recurring
      // leases (rent_baisa is the monthly rent), the period rate for short lets.
      perMonth:
        data.paymentFrequency in shortUnit
          ? t(`financial.perPeriod.${data.paymentFrequency}`)
          : t("financial.perMonth"),
      frequency: t("financial.frequency"),
      frequencyValue: t(`frequency.${data.paymentFrequency}`),
      deposit: t("financial.deposit"),
      depositHeld: t("financial.depositHeld"),
      depositReturned: t("financial.depositReturned"),
    },
    schedule: {
      heading: t("schedule.heading"),
      no: t("schedule.no"),
      period: t("schedule.period"),
      dueDate: t("schedule.dueDate"),
      amount: t("schedule.amount"),
      cheque: t("schedule.cheque"),
      to: t("schedule.to"),
      total: t("schedule.total"),
      empty: t("schedule.empty"),
    },
    attestation: {
      heading: t("attestation.heading"),
      statusText: data.municipalityAttested ? t("attestation.attested") : t("attestation.notAttested"),
      number: t("attestation.number"),
    },
    clauses: {
      heading: t("clauses.heading"),
      items: t.raw("clauses.items") as string[],
    },
    signatures: {
      heading: t("signatures.heading"),
      firstParty: t("signatures.firstParty"),
      secondParty: t("signatures.secondParty"),
      signature: t("signatures.signature"),
      date: t("signatures.date"),
    },
    footer: {
      poweredBy: t("footer.poweredBy"),
      pageLabel: (n: number, total: number) =>
        t("footer.page", { n: String(n), total: String(total) }),
    },
  }
}
