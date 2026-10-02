import { createTranslator } from "next-intl"

import type { Locale } from "@/i18n/config"

/**
 * Every translation-dependent string the owner statement prints, resolved
 * through next-intl here so the document component stays a pure function of
 * plain data (§14 rule 3: all user-facing text through i18n, including PDFs).
 * The statement is produced in a language chosen on the request (the owner's
 * own, or an office ?lang= override), independent of the viewer, so the route
 * loads the message tree directly rather than through getTranslations.
 */
export type Messages = Record<string, unknown>

type LooseTranslator = ((key: string, values?: Record<string, string | number>) => string) & {
  raw: (key: string) => unknown
}

export type OwnerStatementStrings = {
  documentTitle: string
  preparedFor: string
  period: string
  generatedOn: string
  allBuildings: string
  share: string
  headline: string
  summary: {
    heading: string
    rentCollected: string
    lessExpenses: string
    lessManagementFee: (percent: string) => string
    /** The same label without a rate, used when the statement spans buildings
     *  whose fee rates differ so no single "(X%)" would be honest. */
    lessManagementFeePlain: string
    netPayable: string
    outstandingNote: string
  }
  byBuilding: {
    heading: string
    building: string
    share: string
    collected: string
    expenses: string
    fee: string
    net: string
    total: string
  }
  income: {
    heading: string
    date: string
    building: string
    unit: string
    receipt: string
    method: string
    amount: string
    empty: string
  }
  outstanding: {
    heading: string
    dueDate: string
    building: string
    unit: string
    amount: string
    empty: string
  }
  expenses: {
    heading: string
    date: string
    building: string
    category: string
    vendor: string
    billable: string
    owner: string
    other: string
    amount: string
    empty: string
  }
  methods: (key: string) => string
  categories: (key: string) => string
  incomeKinds: (key: string) => string
  shareNote: string
  footer: {
    poweredBy: string
    pageLabel: (n: number, total: number) => string
  }
}

export const buildOwnerStatementStrings = (
  locale: Locale,
  messages: Messages
): OwnerStatementStrings => {
  const t = createTranslator({
    locale,
    messages,
    namespace: "portal.owner.statement",
  }) as unknown as LooseTranslator

  return {
    documentTitle: t("documentTitle"),
    preparedFor: t("preparedFor"),
    period: t("period"),
    generatedOn: t("generatedOn"),
    allBuildings: t("allBuildings"),
    share: t("share"),
    headline: t("headline"),
    summary: {
      heading: t("summary.heading"),
      rentCollected: t("summary.rentCollected"),
      lessExpenses: t("summary.lessExpenses"),
      lessManagementFee: (percent: string) => t("summary.lessManagementFee", { percent }),
      lessManagementFeePlain: t("summary.lessManagementFeePlain"),
      netPayable: t("summary.netPayable"),
      outstandingNote: t("summary.outstandingNote"),
    },
    byBuilding: {
      heading: t("byBuilding.heading"),
      building: t("byBuilding.building"),
      share: t("byBuilding.share"),
      collected: t("byBuilding.collected"),
      expenses: t("byBuilding.expenses"),
      fee: t("byBuilding.fee"),
      net: t("byBuilding.net"),
      total: t("byBuilding.total"),
    },
    income: {
      heading: t("income.heading"),
      date: t("income.date"),
      building: t("income.building"),
      unit: t("income.unit"),
      receipt: t("income.receipt"),
      method: t("income.method"),
      amount: t("income.amount"),
      empty: t("income.empty"),
    },
    outstanding: {
      heading: t("outstanding.heading"),
      dueDate: t("outstanding.dueDate"),
      building: t("outstanding.building"),
      unit: t("outstanding.unit"),
      amount: t("outstanding.amount"),
      empty: t("outstanding.empty"),
    },
    expenses: {
      heading: t("expenses.heading"),
      date: t("expenses.date"),
      building: t("expenses.building"),
      category: t("expenses.category"),
      vendor: t("expenses.vendor"),
      billable: t("expenses.billable"),
      owner: t("expenses.owner"),
      other: t("expenses.other"),
      amount: t("expenses.amount"),
      empty: t("expenses.empty"),
    },
    // methods.${enum}: cash | cheque | bank_transfer | card | online
    methods: (key: string) => t(`methods.${key}`),
    // categories.${enum}: maintenance | utilities | municipality | insurance | ...
    categories: (key: string) => t(`categories.${key}`),
    // incomeKinds.${type}: billboard | parking | antenna | atm | vending (0057)
    incomeKinds: (key: string) => t(`incomeKinds.${key}`),
    shareNote: t("shareNote"),
    footer: {
      poweredBy: t("footer.poweredBy"),
      pageLabel: (n: number, total: number) =>
        t("footer.page", { n: String(n), total: String(total) }),
    },
  }
}
