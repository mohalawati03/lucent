"use client"

import { useTranslations } from "next-intl"

import { FilterBar, type FilterDef } from "@/components/shared/filter-bar"

import { chequeStatuses, type DueBucket } from "../status"

/**
 * The cheque register's filter bar: the shared `FilterBar` carrying exactly the
 * dimensions this page's SERVER already reads (cheques/page.tsx) — a search
 * over the cheque number, the payer and the tenant, status, a due-date range
 * folded into one chip with presets, building, bank and owner — plus the one
 * order the keyset executes, and the three NARROWINGS that arrive from
 * somewhere else in the app.
 *
 * Every control here rewrites the query string and the server re-fetches (§13);
 * nothing is filtered in the browser, and the bank, building and owner option
 * lists are the ones the PAGE read under the caller's own session, so a chip can
 * only ever offer a row its holder may already see.
 *
 * ── the three flags, and why they have no control ────────────────────────────
 * `due` comes from the alerts band above, `ready` from the dashboard's
 * "ready to deposit" queue row, `contract` from a contract record. None of them
 * is something a person picks out of a menu here, so each is `kind: "flag"`
 * without a control: its only affordance is the removable chip that STATES it.
 * That replaces the three bespoke one-off banners this page used to stack above
 * its toolbar, each saying the same thing in a shape nothing else in the app
 * used, and it means the reader can now see at a glance every narrowing that is
 * on — including the alert bucket, which the old page never stated in the chip
 * row at all.
 *
 * ── `due` rides in `drop` ────────────────────────────────────────────────────
 * Changing any filter drops the keyset cursor AND the alert bucket, exactly as
 * the chip row it replaces did: a bucket defines its own status window, so a
 * status pick and a live alert must never contradict each other on screen.
 */

export const ChequesFilterBar = ({
  banks,
  buildings,
  owners,
  q,
  status,
  bank,
  building,
  owner,
  from,
  to,
  due,
  ready,
  contract,
  sort,
  dir,
  shown,
  total,
}: {
  banks: string[]
  buildings: { id: string; name: string }[]
  owners: { id: string; name: string }[]
  q: string
  status: string
  bank: string
  building: string
  owner: string
  from: string
  to: string
  due: DueBucket
  ready: boolean
  contract: boolean
  sort: string
  dir: "asc" | "desc"
  shown: number
  total: number
}) => {
  const t = useTranslations("property.cheques")

  const filters: FilterDef[] = [
    {
      key: "status",
      label: t("filters.status"),
      value: status,
      allLabel: t("filters.allStatuses"),
      options: chequeStatuses.map((value) => ({ value, label: t(`status.${value}`) })),
    },
    {
      kind: "dateRange",
      label: t("filters.dateRange"),
      fromKey: "from",
      toKey: "to",
      from,
      to,
    },
    ...(buildings.length > 0
      ? [
          {
            key: "building",
            label: t("filters.building"),
            value: building,
            allLabel: t("filters.allBuildings"),
            // Buildings, banks and owners grow with the office, not with the
            // product: past a dozen a search field is two keystrokes where a
            // plain list is a scroll (select-menu.tsx's own rule).
            searchable: buildings.length > 8,
            options: buildings.map((b) => ({ value: b.id, label: b.name })),
          } satisfies FilterDef,
        ]
      : []),
    ...(banks.length > 0
      ? [
          {
            key: "bank",
            label: t("filters.bank"),
            value: bank,
            allLabel: t("filters.allBanks"),
            searchable: banks.length > 8,
            options: banks.map((b) => ({ value: b, label: b })),
          } satisfies FilterDef,
        ]
      : []),
    ...(owners.length > 0
      ? [
          {
            key: "owner",
            label: t("filters.owner"),
            value: owner,
            allLabel: t("filters.allOwners"),
            searchable: owners.length > 8,
            options: owners.map((o) => ({ value: o.id, label: o.name })),
          } satisfies FilterDef,
        ]
      : []),
    // Only the bucket that is actually on becomes a chip; there is never more
    // than one, because a cheque falls in at most one bucket.
    ...(due
      ? [
          {
            kind: "flag",
            key: "due",
            on: due,
            label: t(`due.${due}`),
            value: true,
          } satisfies FilterDef,
        ]
      : []),
    {
      kind: "flag",
      key: "ready",
      label: t("readyToDepositScope"),
      value: ready,
    },
    {
      kind: "flag",
      key: "contract",
      label: t("scopedToContract"),
      value: contract,
    },
  ]

  return (
    <FilterBar
      search={{
        key: "q",
        value: q,
        label: t("searchLabel"),
        placeholder: t("searchPlaceholder"),
      }}
      filters={filters}
      sort={{
        /* ONE LIST OF WHOLE ORDERS (founder item 6b: "wtf is direction
           sort?"). The field name and the direction were two controls the
           reader had to multiply together; each line below is that
           multiplication already worked out. Every one of them writes the SAME
           two params the server has always read, so bookmarks, saved views and
           server predicates are untouched. The register opens on the due
           date — "what is due next" is the question it exists to answer — and
           now names every OTHER column of the cheque row too: the amount, the
           status, the bank and the number. The tenant and the unit are joins
           the query cannot order cheques by, so they are deliberately absent
           rather than offered and ignored. */
        choices: [
          { value: "due", dir: "asc", label: t("sortChoices.dueAsc") },
          { value: "due", dir: "desc", label: t("sortChoices.dueDesc") },
          { value: "amount", dir: "desc", label: t("sortChoices.amountDesc") },
          { value: "amount", dir: "asc", label: t("sortChoices.amountAsc") },
          { value: "status", dir: "asc", label: t("sortChoices.status") },
          { value: "bank", dir: "asc", label: t("sortChoices.bankAsc") },
          { value: "bank", dir: "desc", label: t("sortChoices.bankDesc") },
          { value: "number", dir: "asc", label: t("sortChoices.number") },
        ],
        value: sort,
        dir,
        defaultValue: "due",
        defaultDir: "asc",
      }}
      count={{ shown, total }}
      view={{ listKey: "cheques" }}
      drop={["after", "before", "due"]}
    />
  )
}
