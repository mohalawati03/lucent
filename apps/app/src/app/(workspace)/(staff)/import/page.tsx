import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { PageHeader } from "@/components/shared/page-header"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { ArchiveCard } from "@/components/property/export/archive-card"
import { ExportButton } from "@/components/property/export/export-button"
import { ImportWizard } from "@/components/property/import/import-wizard"
import { TemplateDownloads } from "@/components/property/import/template-downloads"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { importableTypes } from "@/lib/import/fields"
import { EXPORT_ENTITIES } from "@/lib/export/entities"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.import")
  return { title: t("title") }
}

export default async function ImportExportPage() {
  const user = await requireProductRole("property", "staff")
  const org = await getOrgContext()
  const t = await getTranslations("property.import")
  const tExport = await getTranslations("property.export")

  const role = user.roles.property ?? "staff"
  const types = importableTypes(role)
  const canExport = hasProductRole(user, "property", "manager")
  const readOnly = org?.isReadOnly ?? false

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
      {/* The subtitle only promises what the reader can do: the export section
          below is manager-gated, so staff get an honest sentence naming who
          exports rather than "take your data out again at any time". */}
      <PageHeader
        title={t("title")}
        description={canExport ? t("subtitle") : t("subtitleStaff")}
      />

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="heading text-base">{t("importTitle")}</h2>
          <p className="pt-0.5 text-sm text-muted-foreground">{t("importBody")}</p>
        </div>
        <Card>
          <CardContent>
            <ImportWizard types={types} readOnly={readOnly} />
          </CardContent>
        </Card>
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="heading text-base">{t("template.sectionTitle")}</h2>
          <p className="pt-0.5 text-sm text-muted-foreground">{t("template.body")}</p>
        </div>
        <TemplateDownloads />
      </section>

      {canExport && (
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="heading text-base">{tExport("title")}</h2>
            <p className="pt-0.5 text-sm text-muted-foreground">{tExport("body")}</p>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>{tExport("listsTitle")}</CardTitle>
              <CardDescription>{tExport("listsBody")}</CardDescription>
            </CardHeader>
            <CardContent>
              {/* CENTRED, like the template pills below and the wizard's type
                  pills above (founder note 34) — one alignment for the whole
                  import/export page, in place of the start-ragged grid. */}
              <div className="flex flex-wrap justify-center gap-2">
                {EXPORT_ENTITIES.map((entity) => (
                  <ExportButton
                    key={entity}
                    entity={entity}
                    label={tExport(`sheets.${entity}`)}
                    size="default"
                    variant="outline"
                    /* FLAT stays (note 38: "remove the pill shadows"), and the
                       slight border joins it (note 34): the outline variant's
                       near-card fill was white-on-white on this card, so the
                       pill takes the same border-border hairline the
                       Import-from-Excel type pills wear — the treatment the
                       founder pointed at — and reads as a control again.
                       shadow-none must silence both palettes' defaults, hence
                       the dark: restatement. */
                    className="border-border shadow-none dark:shadow-none"
                  />
                ))}
              </div>
            </CardContent>
          </Card>
          <ArchiveCard />
        </section>
      )}
    </div>
  )
}
