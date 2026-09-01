import { getTranslations } from "next-intl/server"
import { PaletteIcon, RulerIcon, TriangleAlertIcon } from "lucide-react"

import { PageHeader } from "@/components/shared/page-header"
import { Badge } from "@/components/ui/badge"

import {
  Block,
  GroupLabel,
  Note,
  Panel,
  Rail,
  arabicFont,
  arabicType,
  latinFont,
  latinType,
  Spec,
  Swatch,
} from "./kit"

/**
 * FOUNDATIONS — the layer every primitive is made of: the palette, the type
 * scale, spacing, radius, shadow, and the ledger rule shown on its own.
 *
 * A server component. Nothing here needs state, so nothing here ships
 * JavaScript, which is also the honest demonstration: the foundation layer is
 * CSS tokens and utilities and costs the office nothing at runtime.
 */
export const Foundations = async () => {
  const t = await getTranslations("ui.showcase.foundations")

  return (
    <section id="foundations" className="flex scroll-mt-16 flex-col gap-10">
      {/* THE LEDGER RULE under a page title — the first place the brief names
          for it. It now lives inside PageHeader, so the section no longer draws
          its own; the rule below the title is the component's. */}
      <PageHeader title={t("title")} description={t("description")} />

      {/* ── palette ─────────────────────────────────────────────────────────── */}
      <Block
        id="palette"
        title={t("palette.title")}
        note={t("palette.description")}
      >
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-4">
            <GroupLabel>{t("palette.surfaces")}</GroupLabel>
            <Panel className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
              <Swatch
                chipClassName="bg-background"
                token="--surface-base"
                utility="bg-background"
                value="#EDE7DA"
                role={t("palette.roles.base")}
              />
              <Swatch
                chipClassName="bg-card"
                token="--surface-raised"
                utility="bg-card"
                value="#FAF8F4"
                role={t("palette.roles.raised")}
              />
              <Swatch
                chipClassName="bg-muted"
                token="--surface-sunken"
                utility="bg-muted"
                value="#E8E1D2"
                role={t("palette.roles.sunken")}
              />
              <Swatch
                chipClassName="bg-popover"
                token="--popover"
                utility="bg-popover"
                value="#FFFDFA"
                role={t("palette.roles.popover")}
              />
              <Swatch
                chipClassName="bg-secondary"
                token="--secondary"
                utility="bg-secondary"
                value="#EFEADE"
                role={t("palette.roles.secondary")}
              />
              <Swatch
                chipClassName="bg-accent"
                token="--accent"
                utility="bg-accent"
                value="#E5DDCC"
                role={t("palette.roles.accent")}
              />
            </Panel>
          </div>

          <div className="flex flex-col gap-4">
            <GroupLabel>{t("palette.text")}</GroupLabel>
            <Panel className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
              <Swatch
                specimen
                chipClassName="text-foreground"
                token="--text-primary"
                utility="text-foreground"
                value="#131B26"
                role={t("palette.roles.ink")}
              />
              <Swatch
                specimen
                chipClassName="text-muted-foreground"
                token="--text-secondary"
                utility="text-muted-foreground"
                value="#425B73"
                role={t("palette.roles.iceText")}
              />
              <Swatch
                specimen
                chipClassName="text-[var(--text-tertiary)]"
                token="--text-tertiary"
                utility="text-[var(--text-tertiary)]"
                value="color-mix(ice 72%, page)"
                role={t("palette.roles.tertiary")}
              />
            </Panel>
          </div>

          <div className="flex flex-col gap-4">
            <GroupLabel>{t("palette.borders")}</GroupLabel>
            <Panel className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
              <Swatch
                chipClassName="bg-border"
                token="--border-subtle"
                utility="border-border"
                value="#DED5C3"
                role={t("palette.roles.subtle")}
              />
              <Swatch
                chipClassName="bg-input"
                token="--border-strong"
                utility="border-input"
                value="#D5CAB4"
                role={t("palette.roles.strong")}
              />
            </Panel>
          </div>

          <div className="flex flex-col gap-4">
            <GroupLabel>{t("palette.signature")}</GroupLabel>
            <Panel className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
              <Swatch
                chipClassName="bg-dune"
                token="--dune"
                utility="bg-dune"
                value="#D9C9AE"
                role={t("palette.roles.dune")}
              />
              <Swatch
                specimen
                chipClassName="text-ice"
                token="--ice"
                utility="text-ice / bg-ice"
                value="#425B73"
                role={t("palette.roles.ice")}
              />
              <Swatch
                chipClassName="bg-comet"
                token="--comet"
                utility="bg-comet"
                value="#99C5DF"
                role={t("palette.roles.comet")}
              />
            </Panel>
            <div className="grid gap-3 sm:grid-cols-2">
              <Note>{t("palette.duneNote")}</Note>
              <Note>{t("palette.cometNote")}</Note>
            </div>
            {/* Dune doing its actual job: a fill with the page's own ink on top.
                text-foreground rather than a hex, so the pair survives the dark
                palette, where Dune is a warm near-black and the ink is a warm
                white. */}
            <Rail>
              <Spec code="bg-dune text-foreground" caption={t("palette.duneTag")}>
                <span className="inline-flex h-6 items-center rounded-full bg-dune px-2.5 text-xs font-medium text-foreground">
                  {t("palette.duneTagExample")}
                </span>
              </Spec>
              <Spec code="bg-dune ledger-edge" caption={t("palette.duneBand")}>
                <span className="flex h-8 w-48 items-center bg-dune ps-3 text-xs font-medium text-foreground ledger-edge">
                  {t("palette.duneBandExample")}
                </span>
              </Spec>
            </Rail>
          </div>

          <div className="flex flex-col gap-4">
            <GroupLabel>{t("palette.brand")}</GroupLabel>
            <Panel className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
              <Swatch
                chipClassName="bg-primary"
                token="--primary"
                utility="bg-primary"
                value={t("palette.runtime")}
                role={t("palette.roles.brandPrimary")}
              />
              <Swatch
                chipClassName="bg-brand-wash"
                token="--brand-wash"
                utility="bg-brand-wash"
                value={t("palette.runtime")}
                role={t("palette.roles.brandWash")}
              />
              <Swatch
                specimen
                chipClassName="text-brand-ink"
                token="--brand-ink"
                utility="text-brand-ink"
                value={t("palette.runtime")}
                role={t("palette.roles.brandInk")}
              />
            </Panel>
            <Note icon={<PaletteIcon aria-hidden />}>
              {t("palette.brandNote")}
            </Note>
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <GroupLabel>{t("palette.status")}</GroupLabel>
              {/* The one place on this page a badge is used as a warning about
                  the system rather than as a specimen of it. */}
              <Badge variant="outline">{t("palette.neverBranded")}</Badge>
            </div>
            <Panel className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
              {/* `specimen` so each chip shows the INK on its own WASH: the pair
                  is the token, and a wash on its own says nothing about whether
                  the label on it can be read. */}
              <Swatch
                specimen
                chipClassName="bg-cleared-surface text-cleared"
                token="--status-cleared"
                utility="text-cleared / bg-cleared-surface"
                value="#2F7D4F on #E2ECDF"
                role={t("palette.roles.cleared")}
              />
              <Swatch
                specimen
                chipClassName="bg-overdue-surface text-overdue"
                token="--status-overdue"
                utility="text-overdue / bg-overdue-surface"
                value="#B8862B on #F1E7D0"
                role={t("palette.roles.overdue")}
              />
              <Swatch
                specimen
                chipClassName="bg-bounced-surface text-bounced"
                token="--status-bounced"
                utility="text-bounced / bg-bounced-surface"
                value="#B4453C on #F2E0D8"
                role={t("palette.roles.bounced")}
              />
              <Swatch
                specimen
                chipClassName="bg-pending-surface text-pending"
                token="--status-pending"
                utility="text-pending / bg-pending-surface"
                value="#425B73 on #E9E3D6"
                role={t("palette.roles.pending")}
              />
            </Panel>
            <Note>{t("palette.statusNote")}</Note>
          </div>

          <Note>{t("palette.valueNote")}</Note>
        </div>
      </Block>

      {/* ── the plane hierarchy ─────────────────────────────────────────────── */}
      <Block
        id="surfaces"
        title={t("surfaces.title")}
        note={t("surfaces.description")}
      >
        <div className="rounded-lg border border-border bg-background p-4">
          <p className="pb-3 text-sm text-muted-foreground">
            {t("surfaces.base")}
          </p>
          <div className="rounded-lg border border-border bg-card p-4">
            <p className="pb-3 text-sm text-muted-foreground">
              {t("surfaces.raised")}
            </p>
            <div className="rounded-md border border-border bg-muted p-4">
              <p className="pb-3 text-sm text-muted-foreground">
                {t("surfaces.sunken")}
              </p>
              <div className="rounded-md border border-border bg-popover p-4 shadow-md">
                <p className="text-sm text-muted-foreground">
                  {t("surfaces.popover")}
                </p>
              </div>
            </div>
          </div>
        </div>
      </Block>

      {/* ── type scale ──────────────────────────────────────────────────────── */}
      <Block id="type" title={t("type.title")} note={t("type.description")}>
        <div className="flex flex-col gap-8">
          <Panel className="flex flex-col">
            {/* Two columns, each carrying its OWN dir and lang. That is what
                makes the Arabic decision visible in the English workspace and
                the Latin one visible in the Arabic workspace: --leading-ui and
                the font stack are keyed on [dir="rtl"], so a subtree that
                declares its direction gets the right leading and the right
                family without this page branching on the locale. */}
            <div className="grid gap-x-8 gap-y-0 md:grid-cols-2">
              <GroupLabel className="pb-3">{t("type.latin")}</GroupLabel>
              <GroupLabel className="hidden pb-3 md:block">
                {t("type.arabic")}
              </GroupLabel>
            </div>
            {(
              [
                ["text-3xl", "32", "type.uses.display"],
                ["text-2xl", "24", "type.uses.pageTitleLarge"],
                ["text-xl", "20", "type.uses.pageTitle"],
                ["text-lg", "18", "type.uses.sectionTitle"],
                ["text-base", "16", "type.uses.bodyTouch"],
                ["text-sm", "15", "type.uses.body"],
                ["text-xs", "14", "type.uses.tableHeader"],
                ["text-2xs", "12", "type.uses.label"],
              ] as const
            ).map(([cls, px, useKey]) => (
              <div key={cls} className="flex flex-col gap-2 py-4 first:pt-0">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <code dir="ltr" className="w-fit font-mono text-2xs leading-normal font-medium text-foreground">
                    {cls}
                  </code>
                  <span className="numeric font-mono text-2xs text-muted-foreground">
                    {px}px
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {t(useKey)}
                  </span>
                </div>
                <div className="grid gap-x-8 gap-y-2 md:grid-cols-2">
                  <p dir="ltr" lang="en" className={`${latinFont} ${cls}`}>
                    {t("type.specimenLatin")}
                  </p>
                  <p dir="rtl" lang="ar" className={`${arabicFont} ${cls}`}>
                    {t("type.specimenArabic")}
                  </p>
                </div>
                <hr className="ledger-rule" />
              </div>
            ))}
            <Note className="mt-2">{t("type.floorNote")}</Note>
          </Panel>

          {/* The line-height decision, made visible. Same size, same words,
              three lines each, so the 1.5 / 1.85 difference is the only thing
              that separates the two columns. */}
          <div className="flex flex-col gap-4">
            <GroupLabel>{t("type.leadingTitle")}</GroupLabel>
            <div className="grid gap-4 md:grid-cols-2">
              <Panel className="flex flex-col gap-2">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <code dir="ltr" className="w-fit font-mono text-2xs font-medium text-foreground">
                    --leading-ui
                  </code>
                  <span className="numeric font-mono text-2xs text-muted-foreground">
                    1.5
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {t("type.latin")}
                  </span>
                </div>
                <hr className="ledger-rule" />
                <p
                  dir="ltr"
                  lang="en"
                  className={`${latinType} pt-1 text-sm`}
                >
                  {t("type.paragraphLatin")}
                </p>
              </Panel>
              <Panel className="flex flex-col gap-2">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <code dir="ltr" className="w-fit font-mono text-2xs font-medium text-foreground">
                    --leading-ui
                  </code>
                  <span className="numeric font-mono text-2xs text-muted-foreground">
                    1.85
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {t("type.arabic")}
                  </span>
                </div>
                <hr className="ledger-rule" />
                <p
                  dir="rtl"
                  lang="ar"
                  className={`${arabicType} pt-1 text-sm`}
                >
                  {t("type.paragraphArabic")}
                </p>
              </Panel>
            </div>
            <Note>{t("type.leadingNote")}</Note>
            {/* The finding this block turned up. It belongs on the page rather
                than only in a report, because it is a decision the founder has
                to take about globals.css, which no builder may touch. */}
            <Note tone="warning" icon={<TriangleAlertIcon aria-hidden />}>
              {t("type.leadingWarning")}
            </Note>
          </div>

          {/* The three type utilities. */}
          <div className="flex flex-col gap-4">
            <GroupLabel>{t("type.utilities")}</GroupLabel>
            <Panel className="grid gap-6 md:grid-cols-3">
              <Spec code="heading" caption={t("type.headingUse")}>
                <p className="heading text-lg">{t("type.specimenLatin")}</p>
                <p
                  dir="rtl"
                  lang="ar"
                  className={`${arabicFont} heading text-lg`}
                >
                  {t("type.specimenArabic")}
                </p>
              </Spec>
              <Spec code="label-caps" caption={t("type.labelCapsUse")}>
                <p className="label-caps text-muted-foreground">
                  {t("type.labelCapsExample")}
                </p>
                <p
                  dir="rtl"
                  lang="ar"
                  className={`${arabicFont} label-caps text-muted-foreground`}
                >
                  {t("type.labelCapsExampleAr")}
                </p>
              </Spec>
              <Spec code="numeric" caption={t("type.numericUse")}>
                <p className="numeric text-sm">1,250.000 · 12,400.000</p>
                <p className="numeric text-sm">375.500 · 111,111.000</p>
              </Spec>
            </Panel>
          </div>
        </div>
      </Block>

      {/* ── spacing ─────────────────────────────────────────────────────────── */}
      <Block
        id="spacing"
        title={t("spacing.title")}
        note={t("spacing.description")}
      >
        <Panel className="flex flex-col gap-3">
          {(
            [
              ["1", "4"],
              ["2", "8"],
              ["3", "12"],
              ["4", "16"],
              ["6", "24"],
              ["8", "32"],
              ["12", "48"],
              ["16", "64"],
            ] as const
          ).map(([step, px]) => (
            <div key={step} className="flex items-center gap-3">
              {/* One bar per step, drawn at exactly the step's own width. The
                  classes are literal so Tailwind sees them; no inline style,
                  no arbitrary value. */}
              <span
                aria-hidden
                className={
                  {
                    "1": "h-4 w-1",
                    "2": "h-4 w-2",
                    "3": "h-4 w-3",
                    "4": "h-4 w-4",
                    "6": "h-4 w-6",
                    "8": "h-4 w-8",
                    "12": "h-4 w-12",
                    "16": "h-4 w-16",
                  }[step] + " shrink-0 rounded-sm bg-dune"
                }
              />
              <code dir="ltr" className="w-fit font-mono text-2xs font-medium text-foreground">
                {`gap-${step} · p-${step}`}
              </code>
              <span className="numeric font-mono text-2xs text-muted-foreground">
                {px}px
              </span>
            </div>
          ))}
          <Note className="mt-1">{t("spacing.note")}</Note>
        </Panel>
      </Block>

      {/* ── radius and shadow ───────────────────────────────────────────────── */}
      <div className="grid gap-10 xl:grid-cols-2">
        <Block
          id="radius"
          title={t("radius.title")}
          note={t("radius.description")}
        >
          <Panel>
            <Rail>
              {(
                [
                  ["rounded-sm", "6", "radius.uses.sm"],
                  ["rounded-md", "10", "radius.uses.md"],
                  ["rounded-lg", "14", "radius.uses.lg"],
                  ["rounded-full", "—", "radius.uses.full"],
                ] as const
              ).map(([cls, px, useKey]) => (
                <Spec
                  key={cls}
                  code={cls}
                  caption={
                    <span className="flex flex-col">
                      <span className="numeric font-mono text-2xs">
                        {px === "—" ? t("radius.pill") : `${px}px`}
                      </span>
                      <span>{t(useKey)}</span>
                    </span>
                  }
                >
                  <span
                    aria-hidden
                    className={`${cls} block size-16 border border-input bg-muted`}
                  />
                </Spec>
              ))}
            </Rail>
          </Panel>
        </Block>

        <Block
          id="shadow"
          title={t("shadow.title")}
          note={t("shadow.description")}
        >
          {/* Shown on the PAGE, not on a card: a shadow's whole job is to lift a
              surface off the one behind it, and on a card it would have nothing
              to lift off. */}
          <div className="rounded-lg border border-border bg-background p-6">
            <Rail className="items-start">
              {(
                [
                  ["shadow-xs", "shadow.uses.xs"],
                  ["shadow-sm", "shadow.uses.sm"],
                  ["shadow-md", "shadow.uses.md"],
                ] as const
              ).map(([cls, useKey]) => (
                <Spec key={cls} code={cls} caption={t(useKey)}>
                  <span
                    aria-hidden
                    className={`${cls} block size-20 rounded-md border border-border bg-card`}
                  />
                </Spec>
              ))}
            </Rail>
            <Note className="mt-6">{t("shadow.note")}</Note>
          </div>
        </Block>
      </div>

      {/* ── THE LEDGER RULE ─────────────────────────────────────────────────── */}
      <Block
        id="ledger"
        title={t("ledger.title")}
        note={t("ledger.description")}
        aside={<Badge variant="default">{t("ledger.badge")}</Badge>}
      >
        <div className="flex flex-col gap-6">
          <div className="grid gap-4 xl:grid-cols-2">
            {/* As its own hr, under a title. */}
            <Panel className="flex flex-col gap-3">
              <Spec code="ledger-rule" caption={t("ledger.asRule")} />
              <div className="rounded-md border border-dashed border-input p-0 pt-3">
                <h5 className="heading px-4 text-base">
                  {t("ledger.demoTitle")}
                </h5>
                <hr className="ledger-rule mt-3" />
                <p className="px-4 pt-3 pb-3 text-sm text-muted-foreground">
                  {t("ledger.demoBody")}
                </p>
              </div>
              {/* The inset, measured. The 16px marker sits where the rule's
                  margin-inline-start is, so the founder can see the 1rem rather
                  than take it on trust — and it mirrors with the page. */}
              <div className="flex items-center gap-2">
                <span aria-hidden className="h-3 w-4 shrink-0 rounded-sm bg-dune" />
                <span className="text-sm text-muted-foreground">
                  {t("ledger.inset")}
                </span>
              </div>
            </Panel>

            {/* As a block's bottom edge. */}
            <Panel className="flex flex-col gap-3">
              <Spec code="ledger-edge" caption={t("ledger.asEdge")} />
              <div className="overflow-hidden rounded-md border border-dashed border-input">
                <div className="ledger-edge flex h-9 items-center bg-muted px-4 text-xs font-medium text-muted-foreground">
                  {t("ledger.bandTitle")}
                </div>
                <p className="px-4 py-3 text-sm text-muted-foreground">
                  {t("ledger.bandBody")}
                </p>
              </div>
              <span className="text-sm text-muted-foreground">
                {t("ledger.edgeNote")}
              </span>
            </Panel>
          </div>

          {/* As a divider in a stack — the sidebar case. */}
          <Panel className="flex flex-col gap-3">
            <Spec code="ledger-rule" caption={t("ledger.asDivider")} />
            <div className="max-w-sm rounded-md border border-dashed border-input py-2">
              {[
                t("ledger.navOverview"),
                t("ledger.navBuildings"),
                t("ledger.navTenants"),
              ].map((label, index) => (
                <div key={label}>
                  {index > 0 && <hr className="ledger-rule my-1" />}
                  <p className="px-4 py-1.5 text-sm">{label}</p>
                </div>
              ))}
            </div>
          </Panel>

          <Note icon={<RulerIcon aria-hidden />}>{t("ledger.mirrorNote")}</Note>
        </div>
      </Block>
    </section>
  )
}
