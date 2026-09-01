import { getTranslations } from "next-intl/server"
import { PlusIcon, TriangleAlertIcon } from "lucide-react"

import { CardField, CardGrid, ListCard } from "@/components/shared/card-grid"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { TableSkeleton } from "@/components/shared/table-skeleton"
import { Avatar, AvatarWithName } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Pagination } from "@/components/ui/pagination"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"
import { Skeleton } from "@/components/ui/skeleton"
import { StatusChip, type StatusTone } from "@/components/ui/status-chip"
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type { Locale } from "@/i18n/config"
import { formatBaisa, formatDate, formatMoney, formatPercent } from "@/lib/format"

import {
  alignmentFigures,
  cheques,
  pick,
  rentRoll,
  rentRollTotals,
} from "./data"
import { Block, GroupLabel, Note, Panel, Rail, Spec } from "./kit"
import { ShowcaseRegister } from "./register"
import { STATUSES, STATUS_ICONS } from "./status"

/**
 * DATA DISPLAY — the surfaces the office reads rather than fills in: badges,
 * status chips, people, cards, and the tables that are most of the product.
 *
 * Every figure on this page is real Omani property data, in baisa, formatted
 * once at this boundary (§7) — because a column of "100.00" tells you nothing
 * about alignment, and a column of 1,250.000 beside 12,400.000 beside
 * 111,111.000 tells you everything.
 *
 * A server component. Only the selectable register needs state, so only the
 * selectable register is an island — and the Pagination below is deliberately
 * NOT one: it is made of links, which is what lets a list paginate from a server
 * page with no JavaScript at all.
 */
export const DataDisplay = async ({ locale }: { locale: Locale }) => {
  const t = await getTranslations("ui.showcase.data")

  const registerRows = cheques.map((row) => ({
    id: row.id,
    due: formatDate(row.due, locale),
    dueIso: row.due,
    number: row.number,
    tenant: pick(row.tenant, locale),
    building: pick(row.building, locale),
    unit: row.unit,
    amount: formatBaisa(row.baisa, locale),
    baisa: row.baisa,
    status: row.status as StatusTone,
    statusLabel: t(`table.statuses.${row.status}`),
  }))

  /* One column plan, shared by the rent roll, its sunken twin and its skeleton,
     so all three are literally the same shape rather than three drawings of
     it — which is the only way a skeleton can promise not to shift the rows. */
  const rentRollColumns = [
    {},
    { width: "6.5rem" },
    { width: "6.5rem" },
    { width: "10rem" },
    { width: "10rem" },
    { width: "10rem" },
  ]

  const rentRollHeads = (
    <>
      <TableHead>{t("table.building")}</TableHead>
      <TableHead align="end">{t("table.units")}</TableHead>
      <TableHead align="end">{t("table.occupied")}</TableHead>
      <TableHead money>{t("table.monthlyRent")}</TableHead>
      <TableHead money>{t("table.collected")}</TableHead>
      <TableHead money>{t("table.outstanding")}</TableHead>
    </>
  )

  /* The five tones, including the neutral one, which is the tone a reader meets
     most often and the one a demo usually forgets. */
  const tones: StatusTone[] = [
    "cleared",
    "pending",
    "overdue",
    "bounced",
    "neutral",
  ]
  const toneLabel = (tone: StatusTone) =>
    tone === "neutral" ? t("statusChip.upcoming") : t(`table.statuses.${tone}`)

  return (
    <section id="data" className="flex scroll-mt-16 flex-col gap-10">
      <PageHeader title={t("title")} description={t("description")} />

      {/* ── badges ──────────────────────────────────────────────────────────── */}
      <Block id="badge" title={t("badge.title")} note={t("badge.description")}>
        <div className="flex flex-col gap-6">
          <Panel className="flex flex-col gap-4">
            <GroupLabel>{t("badge.neutral")}</GroupLabel>
            <Rail>
              <Spec code='variant="default"' caption={t("badge.defaultUse")}>
                <Badge>{t("badge.occupied")}</Badge>
              </Spec>
              <Spec code='variant="outline"' caption={t("badge.outlineUse")}>
                <Badge variant="outline">{t("badge.vacant")}</Badge>
              </Spec>
              {/* Dune in the role the brief names for it: a tag. A FILL with
                  the page's own ink on top, never a text colour. */}
              <Spec code='variant="dune"' caption={t("badge.duneUse")}>
                <Badge variant="dune">{t("badge.dune")}</Badge>
              </Spec>
            </Rail>
          </Panel>

          <Panel className="flex flex-col gap-4">
            <GroupLabel>{t("badge.status")}</GroupLabel>
            {/* Fill + icon + word, four times over, so the meaning survives a
                colour vision deficiency, a greyscale print and a glance from
                across the desk (§3). */}
            <Rail>
              {STATUSES.map((status) => {
                const Icon = STATUS_ICONS[status]
                return (
                  <Spec key={status} code={`variant="${status}"`}>
                    <Badge variant={status}>
                      <Icon aria-hidden />
                      {t(`table.statuses.${status}`)}
                    </Badge>
                  </Spec>
                )
              })}
            </Rail>
            <Note>{t("badge.note")}</Note>
          </Panel>
        </div>
      </Block>

      {/* ── status chip ─────────────────────────────────────────────────────── */}
      <Block
        id="status-chip"
        title={t("statusChip.title")}
        note={t("statusChip.description")}
      >
        <div className="flex flex-col gap-6">
          <Panel className="flex flex-col gap-5">
            <GroupLabel>{t("statusChip.tones")}</GroupLabel>
            <Rail className="items-start">
              {tones.map((tone) => (
                <Spec key={tone} code={`status="${tone}"`}>
                  <StatusChip status={tone} label={toneLabel(tone)} />
                </Spec>
              ))}
            </Rail>
            <hr className="ledger-rule" />
            {/* THE test for this component: with the hue removed, every chip
                must still say what it is. Icon plus word, so it does. */}
            <div className="flex flex-col gap-2">
              <span className="text-sm text-muted-foreground">
                {t("statusChip.greyscale")}
              </span>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3 grayscale">
                {tones.map((tone) => (
                  <StatusChip key={tone} status={tone} label={toneLabel(tone)} />
                ))}
              </div>
            </div>
            <Note>{t("statusChip.note")}</Note>
          </Panel>

          <div className="grid gap-4 xl:grid-cols-2">
            <Panel className="flex flex-col gap-4">
              <GroupLabel>{t("statusChip.domainIcon")}</GroupLabel>
              {/* The escape hatch: a sharper glyph for a domain state that
                  keeps the tone's colour, so a late cheque and a merely open
                  one can differ without inventing a sixth tone. */}
              <Rail className="items-start">
                <Spec code="icon={ClockIcon}" caption={t("statusChip.toneKept")}>
                  <StatusChip
                    status="overdue"
                    icon={STATUS_ICONS.pending}
                    label={t("statusChip.lateLabel")}
                  />
                </Spec>
              </Rail>
              <Note>{t("statusChip.domainIconNote")}</Note>
            </Panel>
            <Panel className="flex flex-col gap-4">
              <GroupLabel>{t("statusChip.vsBadge")}</GroupLabel>
              <Note>{t("statusChip.vsBadgeNote")}</Note>
            </Panel>
          </div>
        </div>
      </Block>

      {/* ── people ──────────────────────────────────────────────────────────── */}
      <Block id="avatar" title={t("avatar.title")} note={t("avatar.description")}>
        <div className="grid gap-4 xl:grid-cols-2">
          <Panel className="flex flex-col gap-4">
            <GroupLabel>{t("sizes")}</GroupLabel>
            <Rail>
              {(["xs", "sm", "md", "lg", "xl"] as const).map((size) => (
                <Spec key={size} code={`size="${size}"`}>
                  <Avatar
                    name={pick(
                      { en: "Salim Al Habsi", ar: "سالم الحبسي" },
                      locale
                    )}
                    size={size}
                  />
                </Spec>
              ))}
            </Rail>
          </Panel>
          <Panel className="flex flex-col gap-4">
            <GroupLabel>{t("avatar.withName")}</GroupLabel>
            <div className="flex flex-col gap-3">
              <AvatarWithName
                name={pick({ en: "Salim Al Habsi", ar: "سالم الحبسي" }, locale)}
                secondary={t("avatar.roleManager")}
              />
              <hr className="ledger-rule" />
              <AvatarWithName
                name="محمد بن سعيد البلوشي"
                secondary={t("avatar.roleTenant")}
              />
              <hr className="ledger-rule" />
              <AvatarWithName
                name="Priya Raghavan"
                secondary={t("avatar.roleStaff")}
              />
            </div>
            <Note>{t("avatar.note")}</Note>
          </Panel>
        </div>
      </Block>

      {/* ── card ────────────────────────────────────────────────────────────── */}
      <Block id="card" title={t("card.title")} note={t("card.description")}>
        <div className="grid gap-4 xl:grid-cols-3">
          <Card>
            {/* THE LEDGER RULE under a card title — the second place the brief
                names. `ledger` emits it as the header's SIBLING, so it insets
                1rem from the CARD's edge rather than from the header's padding,
                which is why it lines up with the rule under the page title. */}
            <CardHeader ledger>
              <CardTitle>{t("card.kpiTitle")}</CardTitle>
              <CardDescription>{t("card.kpiDescription")}</CardDescription>
              <CardAction>
                <Badge variant="cleared">{formatPercent(85, locale)}</Badge>
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-1">
              <p className="numeric text-3xl font-semibold">
                {formatBaisa(rentRollTotals.collectedBaisa, locale)}
              </p>
              <p className="text-sm text-muted-foreground">
                {t("card.kpiOf", {
                  total: formatBaisa(rentRollTotals.rentBaisa, locale),
                })}
              </p>
            </CardContent>
            <hr className="ledger-rule" />
            <CardFooter>
              <Button variant="secondary" size="sm">
                {t("card.kpiAction")}
              </Button>
            </CardFooter>
          </Card>

          <Card size="sm">
            <CardHeader ledger>
              <CardTitle>{t("card.smallTitle")}</CardTitle>
              <CardDescription>{t("card.smallDescription")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-muted-foreground">
                  {t("card.units")}
                </span>
                <span className="numeric text-sm">{rentRollTotals.units}</span>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-muted-foreground">
                  {t("card.occupied")}
                </span>
                <span className="numeric text-sm">
                  {rentRollTotals.occupied}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-muted-foreground">
                  {t("card.outstanding")}
                </span>
                <span className="numeric text-sm text-overdue">
                  {formatBaisa(rentRollTotals.outstandingBaisa, locale)}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("card.plainTitle")}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                {t("card.plainBody")}
              </p>
            </CardContent>
          </Card>
        </div>
      </Block>

      {/* ── segmented ───────────────────────────────────────────────────────── */}
      <Block
        id="segmented"
        title={t("segmented.title")}
        note={t("segmented.description")}
      >
        <Panel className="flex flex-col gap-4">
          <Rail>
            <Spec code="3 items" caption={t("segmented.threeCaption")}>
              <Segmented aria-label={t("segmented.viewLabel")}>
                <SegmentedItem type="button" aria-pressed>
                  {t("segmented.table")}
                </SegmentedItem>
                <SegmentedItem type="button" aria-pressed={false}>
                  {t("segmented.cards")}
                </SegmentedItem>
                <SegmentedItem type="button" aria-pressed={false}>
                  {t("segmented.plan")}
                </SegmentedItem>
              </Segmented>
            </Spec>
            <Spec code="2 items" caption={t("segmented.twoCaption")}>
              <Segmented aria-label={t("segmented.periodLabel")}>
                <SegmentedItem type="button" aria-pressed={false}>
                  {t("segmented.month")}
                </SegmentedItem>
                <SegmentedItem type="button" aria-pressed>
                  {t("segmented.year")}
                </SegmentedItem>
              </Segmented>
            </Spec>
            {/* A track given a width fills it as ONE control: `grow basis-auto`
                rather than `flex-1`, so a long label is not squeezed to the
                width of the shortest one. */}
            <Spec code="w-full" caption={t("segmented.fullCaption")}>
              <Segmented
                aria-label={t("segmented.viewLabel")}
                className="flex w-72"
              >
                <SegmentedItem type="button" aria-pressed>
                  {t("segmented.list")}
                </SegmentedItem>
                <SegmentedItem type="button" aria-pressed={false}>
                  {t("segmented.calendar")}
                </SegmentedItem>
              </Segmented>
            </Spec>
          </Rail>
          <Note>{t("segmented.vsTabsNote")}</Note>
        </Panel>
      </Block>

      {/* ── tables ──────────────────────────────────────────────────────────── */}
      <Block id="table" title={t("table.title")} note={t("table.description")}>
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-4">
            <GroupLabel>{t("table.duneBand")}</GroupLabel>
            <ShowcaseRegister rows={registerRows} band="dune" />
            <div className="grid gap-3 sm:grid-cols-2">
              <Note>{t("table.sortNote")}</Note>
              <Note>{t("table.actionsNote")}</Note>
            </div>
            {/* A finding: the sort control is the one interactive thing in the
                system that never got the coarse-pointer bump. Measured at 19px
                tall on a Pixel against the 44px floor every button, menu row,
                tab and checkbox in the app reaches. Not a file this role may
                change. */}
            <Note tone="warning" icon={<TriangleAlertIcon aria-hidden />}>
              {t("table.sortTouchNote")}
            </Note>
          </div>

          <div className="flex flex-col gap-4">
            <GroupLabel>{t("table.rentRoll")}</GroupLabel>
            {/* The link form of sort: an <a href>, so a server-rendered list
                sorts with no JavaScript at all. The register above uses the
                button form. Both are the same control. */}
            <Table
              label={t("table.rentRollLabel")}
              minWidth="52rem"
              columns={rentRollColumns}
            >
              <TableHeader>
                <TableRow interactive={false}>
                  <TableHead sortDirection={false} sortHref="#table">
                    {t("table.building")}
                  </TableHead>
                  <TableHead align="end">{t("table.units")}</TableHead>
                  <TableHead align="end">{t("table.occupied")}</TableHead>
                  <TableHead money>{t("table.monthlyRent")}</TableHead>
                  <TableHead money>{t("table.collected")}</TableHead>
                  <TableHead money sortDirection="desc" sortHref="#table">
                    {t("table.outstanding")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rentRoll.map((row) => (
                  <TableRow key={row.building.en}>
                    <TableCell>{pick(row.building, locale)}</TableCell>
                    <TableCell numeric align="end">
                      {row.units}
                    </TableCell>
                    <TableCell numeric align="end">
                      {row.occupied}
                    </TableCell>
                    <TableCell money>
                      {formatBaisa(row.rentBaisa, locale)}
                    </TableCell>
                    <TableCell money>
                      {formatBaisa(row.collectedBaisa, locale)}
                    </TableCell>
                    <TableCell
                      money
                      className={
                        row.outstandingBaisa > 0
                          ? "text-overdue"
                          : "text-muted-foreground"
                      }
                    >
                      {formatBaisa(row.outstandingBaisa, locale)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              {/* A totals row is the hardest alignment test in the product: it
                  is the widest figure in the column and it has to line its
                  decimal point up with every row above it. */}
              <TableFooter>
                <TableRow interactive={false}>
                  <TableHead scope="row">{t("table.total")}</TableHead>
                  <TableCell numeric align="end">
                    {rentRollTotals.units}
                  </TableCell>
                  <TableCell numeric align="end">
                    {rentRollTotals.occupied}
                  </TableCell>
                  <TableCell money>
                    {formatBaisa(rentRollTotals.rentBaisa, locale)}
                  </TableCell>
                  <TableCell money>
                    {formatBaisa(rentRollTotals.collectedBaisa, locale)}
                  </TableCell>
                  <TableCell money className="text-overdue">
                    {formatBaisa(rentRollTotals.outstandingBaisa, locale)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
            <Note>
              {t("table.currencyNote", {
                example: formatMoney(1_250_000, locale),
              })}
            </Note>
          </div>

          <div className="flex flex-col gap-4">
            <GroupLabel>{t("table.mutedBand")}</GroupLabel>
            {/* The same rows under the band shipped tables wear today, so the
                founder is choosing between two real pictures rather than
                between two descriptions. Zebra is on here and nowhere else: if
                you can see it as grey, it is wrong. */}
            <Table
              label={t("table.rentRollLabel")}
              minWidth="52rem"
              columns={rentRollColumns}
            >
              <TableHeader band="muted">
                <TableRow interactive={false}>{rentRollHeads}</TableRow>
              </TableHeader>
              <TableBody zebra>
                {rentRoll.map((row) => (
                  <TableRow key={row.building.en}>
                    <TableCell>{pick(row.building, locale)}</TableCell>
                    <TableCell numeric align="end">
                      {row.units}
                    </TableCell>
                    <TableCell numeric align="end">
                      {row.occupied}
                    </TableCell>
                    <TableCell money>
                      {formatBaisa(row.rentBaisa, locale)}
                    </TableCell>
                    <TableCell money>
                      {formatBaisa(row.collectedBaisa, locale)}
                    </TableCell>
                    <TableCell money>
                      {formatBaisa(row.outstandingBaisa, locale)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="grid gap-3 sm:grid-cols-2">
              <Note>{t("table.bandNote")}</Note>
              <Note>{t("table.zebraNote")}</Note>
            </div>
            {/* The bidi finding, in the place it shows: an Arabic tenant name in
                an otherwise English table. Same root cause as the line-height
                warning in Foundations, and not a file a builder may touch. */}
            <Note tone="warning" icon={<TriangleAlertIcon aria-hidden />}>
              {t("table.bidiNote")}
            </Note>
          </div>

          {/* The two empties, INSIDE the table's own shape — which is the point:
              the head, the column widths and the border never change under the
              reader when the rows go away. */}
          <div className="flex flex-col gap-4">
            <GroupLabel>{t("table.emptyTitle")}</GroupLabel>
            <div className="grid gap-4 xl:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Spec
                  code='variant="empty"'
                  caption={t("empty.inTableEmptyCaption")}
                />
                <Table
                  label={t("table.chequesLabel")}
                  columns={[{}, { width: "9rem" }]}
                >
                  <TableHeader>
                    <TableRow interactive={false}>
                      <TableHead>{t("table.tenant")}</TableHead>
                      <TableHead money>{t("table.amount")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableEmpty
                    colSpan={2}
                    title={t("empty.stateTitle")}
                    body={t("empty.stateBody")}
                    action={
                      <Button size="sm">
                        <PlusIcon aria-hidden />
                        {t("empty.stateAction")}
                      </Button>
                    }
                  />
                </Table>
              </div>
              <div className="flex flex-col gap-2">
                <Spec
                  code='variant="filtered"'
                  caption={t("empty.inTableFilteredCaption")}
                />
                <Table
                  label={t("table.chequesLabel")}
                  columns={[{}, { width: "9rem" }]}
                >
                  <TableHeader>
                    <TableRow interactive={false}>
                      <TableHead>{t("table.tenant")}</TableHead>
                      <TableHead money>{t("table.amount")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableEmpty
                    colSpan={2}
                    variant="filtered"
                    title={t("empty.filteredTitle")}
                    body={t("empty.filteredBody")}
                    action={
                      <Button size="sm" variant="secondary">
                        {t("empty.filteredAction")}
                      </Button>
                    }
                  />
                </Table>
              </div>
            </div>
            <Note>{t("empty.twoEmptiesNote")}</Note>
            {/* A finding, and the reason the two panels above look identical:
                TableEmpty always passes `bare`, and `bare` short-circuits the
                variant's own edge and surface, so inside a table only the COPY
                separates the two cases. Compare with the standalone pair in the
                Empty state block, where the edge and the surface do differ. Not
                a file this role may change. */}
            <Note tone="warning" icon={<TriangleAlertIcon aria-hidden />}>
              {t("empty.bareVariantNote")}
            </Note>
          </div>
        </div>
      </Block>

      {/* ── pagination ──────────────────────────────────────────────────────── */}
      <Block
        id="pagination"
        title={t("pagination.title")}
        note={t("pagination.description")}
      >
        <div className="flex flex-col gap-6">
          <Panel className="flex flex-col gap-4">
            <GroupLabel>{t("pagination.counted")}</GroupLabel>
            <Pagination
              shown={50}
              total={312}
              page={4}
              pageCount={7}
              hrefForPage={(page) => `#pagination-${page}`}
              prevHref="#pagination"
              nextHref="#pagination"
              pageSize={{
                value: 50,
                options: [25, 50, 100],
                href: () => "#pagination",
              }}
            />
          </Panel>
          <Panel className="flex flex-col gap-4">
            <GroupLabel>{t("pagination.keyset")}</GroupLabel>
            {/* No total, because a keyset list cannot know one: it fetches one
                row more than it shows to learn whether a next page exists. So
                the count line says how much it has shown rather than inventing
                a denominator. */}
            <Pagination shown={50} prevHref="#pagination" nextHref="#pagination" />
          </Panel>
          <Panel className="flex flex-col gap-4">
            <GroupLabel>{t("pagination.single")}</GroupLabel>
            {/* Both directions unavailable. They are real disabled buttons, not
                dead links, so a keyboard is told there is nothing there. */}
            <Pagination shown={12} total={12} prevHref={null} nextHref={null} />
          </Panel>
          <Note>{t("pagination.note")}</Note>
        </div>
      </Block>

      {/* ── tabular figures ─────────────────────────────────────────────────── */}
      <Block
        id="numeric"
        title={t("numeric.title")}
        note={t("numeric.description")}
      >
        <Panel className="grid gap-6 sm:grid-cols-2">
          <Spec code="numeric" caption={t("numeric.withCaption")}>
            <ul className="flex flex-col gap-1">
              {alignmentFigures.map((baisa) => (
                <li
                  key={baisa}
                  className="numeric border-b border-border py-1 text-end text-sm last:border-0"
                >
                  {formatBaisa(baisa, locale)}
                </li>
              ))}
            </ul>
          </Spec>
          <Spec
            code="font-variant-numeric: normal"
            caption={t("numeric.withoutCaption")}
          >
            {/* Proportional on purpose, so the founder can see what the utility
                is buying: the 1s narrow, the decimal points wander, and a
                column of money stops being a column. */}
            <ul className="flex flex-col gap-1 [font-variant-numeric:normal] [font-feature-settings:'tnum'_0]">
              {alignmentFigures.map((baisa) => (
                <li
                  key={baisa}
                  className="border-b border-border py-1 text-end text-sm last:border-0"
                >
                  {formatBaisa(baisa, locale)}
                </li>
              ))}
            </ul>
          </Spec>
        </Panel>
      </Block>

      {/* ── card grid ───────────────────────────────────────────────────────── */}
      <Block
        id="card-grid"
        title={t("cardGrid.title")}
        note={t("cardGrid.description")}
      >
        <CardGrid label={t("cardGrid.label")}>
          {cheques.slice(0, 3).map((row) => (
            <ListCard
              key={row.id}
              href="#card-grid"
              title={row.number}
              titleClassName="numeric"
              badges={
                <StatusChip
                  status={row.status}
                  label={t(`table.statuses.${row.status}`)}
                />
              }
            >
              <CardField label={t("table.tenant")}>
                {pick(row.tenant, locale)}
              </CardField>
              <CardField label={t("table.unit")}>
                {pick(row.building, locale)} · {row.unit}
              </CardField>
              <CardField label={t("table.due")} className="numeric">
                {formatDate(row.due, locale)}
              </CardField>
              <CardField label={t("table.amount")} className="numeric">
                {formatBaisa(row.baisa, locale)}
              </CardField>
            </ListCard>
          ))}
        </CardGrid>
      </Block>

      {/* ── loading ─────────────────────────────────────────────────────────── */}
      <Block
        id="skeleton"
        title={t("skeleton.title")}
        note={t("skeleton.description")}
      >
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-4">
            <GroupLabel>{t("skeleton.tableTitle")}</GroupLabel>
            {/* The real table, the real colgroup, the real band, the real cell
                padding — the same column plan the rent roll above uses, so the
                rows do not move when the data lands. The HEADS are not
                skeletons at all: the column names are not loading, and showing
                them says what is coming while it comes. */}
            <TableSkeleton
              rows={4}
              minWidth="52rem"
              label={t("table.rentRollLabel")}
              heads={rentRollHeads}
              columns={[
                { bar: "w-2/3" },
                { width: "6.5rem", align: "end", bar: "w-8" },
                { width: "6.5rem", align: "end", bar: "w-8" },
                { width: "10rem", align: "end", bar: "w-24" },
                { width: "10rem", align: "end", bar: "w-24" },
                { width: "10rem", align: "end", bar: "w-24" },
              ]}
            />
            <Note>{t("skeleton.tableNote")}</Note>
          </div>

          <div className="flex flex-col gap-4">
            <GroupLabel>{t("skeleton.barsTitle")}</GroupLabel>
            <Panel className="flex flex-col gap-4">
              <div className="flex items-center gap-3">
                <Skeleton className="size-10 shrink-0 rounded-full" />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-4 w-24" />
                </div>
              </div>
              <hr className="ledger-rule" />
              <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-3/4" />
              </div>
              <Note>{t("skeleton.note")}</Note>
            </Panel>
          </div>
        </div>
      </Block>

      {/* ── empty ───────────────────────────────────────────────────────────── */}
      <Block id="empty" title={t("empty.title")} note={t("empty.description")}>
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 xl:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Spec code='variant="empty"' caption={t("empty.emptyCaption")} />
              <EmptyState
                title={t("empty.stateTitle")}
                body={t("empty.stateBody")}
                action={
                  <Button>
                    <PlusIcon aria-hidden />
                    {t("empty.stateAction")}
                  </Button>
                }
              />
            </div>
            <div className="flex flex-col gap-2">
              <Spec
                code='variant="filtered"'
                caption={t("empty.filteredCaption")}
              />
              <EmptyState
                variant="filtered"
                title={t("empty.filteredTitle")}
                body={t("empty.filteredBody")}
                action={
                  <Button variant="secondary">{t("empty.filteredAction")}</Button>
                }
              />
            </div>
          </div>
          <Note>{t("empty.note")}</Note>
        </div>
      </Block>
    </section>
  )
}
