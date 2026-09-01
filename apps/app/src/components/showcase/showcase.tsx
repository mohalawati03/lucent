import { getTranslations } from "next-intl/server"
import { LockIcon, TriangleAlertIcon } from "lucide-react"

import { PageHeader } from "@/components/shared/page-header"
import { Badge } from "@/components/ui/badge"
import type { Locale } from "@/i18n/config"

import { DataDisplay } from "./data-display"
import { Foundations } from "./foundations"
import { ShowcaseForms } from "./forms"
import { GroupLabel, Note, Panel } from "./kit"
import { ShowcaseOverlays } from "./overlays"

/**
 * THE SHOWCASE — every primitive in the Lucent workspace, in one document, so
 * the design system can be reviewed before a single page consumes it (§4.3).
 *
 * It is a reference document, not a gallery: Foundations first (the layer
 * everything else is made of), then Forms, then Data display, then Overlays and
 * actions, each headed with the PageHeader primitive so the signature appears
 * where the brief says it belongs.
 *
 * It reads the WORKSPACE's language, like every other staff page — there is no
 * locale switch on the page itself, because the product has no locale in its
 * URLs (§5). To review the Arabic, switch the workspace language in the top bar;
 * everything below mirrors, and the type-scale block shows both scripts side by
 * side in either language.
 *
 * ── a note on the ledger rule below every section title ──────────────────────
 * The rule is now part of PageHeader (`rule`, default on) rather than a line
 * each section drew for itself, so the five manual `<hr className="ledger-rule">`
 * that used to follow each header here are gone. The header also hides its own
 * rule when a caller draws one immediately after it, which is why removing them
 * changed nothing on screen at either moment.
 *
 * ── this page is a review gate ───────────────────────────────────────────────
 * It is reachable at /showcase and is deliberately absent from the sidebar. It
 * must be deleted, or put behind a platform-admin check, before production: it
 * is not a customer surface and it names internal decisions.
 */

/**
 * The three lists that say plainly what the system contains — and, more
 * usefully, what it still does not. Component identifiers, so they are code
 * rather than prose and are not translated.
 */
const DELIVERED = [
  "Input · Textarea · Label",
  "Checkbox / CheckboxField",
  "RadioGroup / Radio / RadioField",
  "Toggle / ToggleField",
  "DatePicker",
  "SearchInput",
  "SelectMenu / Combobox",
  "Table (13 parts)",
  "StatusChip",
  "Pagination",
  "TableSkeleton",
  "Modal",
  "Drawer",
  "DropdownMenu (9 parts)",
  "Tabs",
  "Tooltip",
]

const RETROFITTED = [
  "Button (loading, 4 variants)",
  "Badge (dune variant)",
  "Card (CardHeader ledger)",
  "PageHeader (owns the rule)",
  "EmptyState (empty / filtered)",
  "Segmented",
  "Toaster / undoToast",
  "Avatar / AvatarWithName",
  "CardGrid / ListCard / CardField",
  "Skeleton",
  "TableScroller",
  "Select (native, deprecated)",
  "overlay.tsx class strings",
]

const MISSING = [
  "StatTile (a dashboard KPI)",
  "Alert / inline banner",
  "Breadcrumb",
  "Popover (generic)",
]

/**
 * The index. Each entry names the anchor and reuses the BLOCK's own title key
 * rather than a second copy of the same word, so the contents list can never
 * drift out of step with the headings it points at.
 */
const CONTENTS: { section: string; anchors: [string, string][] }[] = [
  {
    section: "foundations",
    anchors: [
      ["palette", "foundations.palette.title"],
      ["surfaces", "foundations.surfaces.title"],
      ["type", "foundations.type.title"],
      ["spacing", "foundations.spacing.title"],
      ["radius", "foundations.radius.title"],
      ["shadow", "foundations.shadow.title"],
      ["ledger", "foundations.ledger.title"],
    ],
  },
  {
    section: "forms",
    anchors: [
      ["label", "forms.label.title"],
      ["input", "forms.input.title"],
      ["textarea", "forms.textarea.title"],
      ["checkbox", "forms.checkbox.title"],
      ["radio", "forms.radio.title"],
      ["toggle", "forms.toggle.title"],
      ["select", "forms.select.title"],
      ["date", "forms.date.title"],
      ["search", "forms.search.title"],
      ["form", "forms.form.title"],
    ],
  },
  {
    section: "data",
    anchors: [
      ["badge", "data.badge.title"],
      ["status-chip", "data.statusChip.title"],
      ["avatar", "data.avatar.title"],
      ["card", "data.card.title"],
      ["segmented", "data.segmented.title"],
      ["table", "data.table.title"],
      ["pagination", "data.pagination.title"],
      ["numeric", "data.numeric.title"],
      ["card-grid", "data.cardGrid.title"],
      ["skeleton", "data.skeleton.title"],
      ["empty", "data.empty.title"],
    ],
  },
  {
    section: "overlays",
    anchors: [
      ["button", "overlays.button.title"],
      ["modal", "overlays.modal.title"],
      ["drawer", "overlays.drawer.title"],
      ["dropdown", "overlays.dropdown.title"],
      ["tabs", "overlays.tabs.title"],
      ["tooltip", "overlays.tooltip.title"],
      ["popover", "overlays.popover.title"],
      ["toast", "overlays.toast.title"],
      ["glass", "overlays.glass.title"],
    ],
  },
]

export const Showcase = async ({ locale }: { locale: Locale }) => {
  const t = await getTranslations("ui.showcase")

  return (
    /* One column, capped: a reference document is read, and a 1366px-wide line
       of prose is not. The tables inside still take the full width they need and
       pan inside their own scroller. */
    <div className="flex max-w-6xl flex-col gap-14">
      {/* THE LEDGER RULE under the page title — the first place the brief names
          for it, and now drawn by PageHeader itself. */}
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={<Badge variant="outline">{t("reviewBadge")}</Badge>}
      />

      {/* The one genuinely alarming thing on the page, so it is the one thing
          wearing a warning colour (§6). */}
      <Note tone="warning" icon={<LockIcon aria-hidden />}>
        {t("gate")}
      </Note>

      {/* ── coverage ────────────────────────────────────────────────────────── */}
      <section id="coverage" className="flex scroll-mt-16 flex-col gap-4">
        <div className="flex flex-col gap-3">
          <h2 className="heading text-lg">{t("coverage.title")}</h2>
          <p className="max-w-prose text-sm text-muted-foreground">
            {t("coverage.description")}
          </p>
          <hr className="ledger-rule" />
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <Panel className="flex flex-col gap-3">
            <GroupLabel>{t("coverage.delivered")}</GroupLabel>
            <ul className="flex flex-col gap-1.5">
              {DELIVERED.map((name) => (
                <li key={name} dir="ltr" className="font-mono text-2xs text-start text-foreground">
                  {name}
                </li>
              ))}
            </ul>
          </Panel>
          <Panel className="flex flex-col gap-3">
            <GroupLabel>{t("coverage.retrofitted")}</GroupLabel>
            <ul className="flex flex-col gap-1.5">
              {RETROFITTED.map((name) => (
                <li key={name} dir="ltr" className="font-mono text-2xs text-start text-foreground">
                  {name}
                </li>
              ))}
            </ul>
          </Panel>
          <Panel className="flex flex-col gap-3">
            <GroupLabel>{t("coverage.missing")}</GroupLabel>
            <ul className="flex flex-col gap-1.5">
              {MISSING.map((name) => (
                <li
                  key={name}
                  dir="ltr"
                  className="font-mono text-2xs text-start text-muted-foreground"
                >
                  {name}
                </li>
              ))}
            </ul>
            <Note tone="warning" icon={<TriangleAlertIcon aria-hidden />}>
              {t("coverage.missingNote")}
            </Note>
          </Panel>
        </div>
      </section>

      {/* ── contents ────────────────────────────────────────────────────────── */}
      <nav aria-label={t("contents")} className="flex flex-col gap-4">
        <div className="flex flex-col gap-3">
          <h2 className="heading text-lg">{t("contents")}</h2>
          <hr className="ledger-rule" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {CONTENTS.map(({ section, anchors }) => (
            <Panel key={section} className="flex flex-col gap-2">
              {/* block + a coarse-pointer bump: an index is a column of small
                  links, and a 22px line is not a touch target. `pointer-coarse:`
                  keys on the device's primary pointer, so the laptop keeps the
                  dense list and a phone gets 44px rows (§2). */}
              <a
                href={`#${section}`}
                className="block py-0.5 text-sm font-medium text-brand-ink hover:underline pointer-coarse:py-3"
              >
                {t(`${section}.title`)}
              </a>
              <hr className="ledger-rule" />
              <ul className="flex flex-col">
                {anchors.map(([anchor, titleKey]) => (
                  <li key={anchor}>
                    <a
                      href={`#${anchor}`}
                      className="block py-0.5 text-sm text-muted-foreground hover:text-brand-ink hover:underline pointer-coarse:py-3"
                    >
                      {t(titleKey)}
                    </a>
                  </li>
                ))}
              </ul>
            </Panel>
          ))}
        </div>
      </nav>

      <Foundations />

      <section id="forms" className="flex scroll-mt-16 flex-col gap-10">
        <PageHeader title={t("forms.title")} description={t("forms.description")} />
        <ShowcaseForms locale={locale} />
      </section>

      <DataDisplay locale={locale} />

      <section id="overlays" className="flex scroll-mt-16 flex-col gap-10">
        <PageHeader
          title={t("overlays.title")}
          description={t("overlays.description")}
        />
        <ShowcaseOverlays />
      </section>
    </div>
  )
}
