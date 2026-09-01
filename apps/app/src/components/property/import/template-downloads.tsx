"use client"

import { useState } from "react"
import { DownloadIcon, FileSpreadsheetIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { downloadXlsx } from "@/components/property/download"
import { downloadTemplate } from "@/app/(workspace)/(staff)/import/actions"
import type { ImportType } from "@/lib/import/types"

const ALL_TYPES: ImportType[] = [
  "buildings",
  "units",
  "owners",
  "shares",
  "tenants",
  "contracts",
  "cheques",
]

/**
 * A blank .xlsx template per import type (§8.10). Contracts and cheques are not
 * wizard-importable (IMPORT_TYPES marks them available: false — those records
 * are created through their own flows, which run the ledger triggers), so their
 * templates download header-only: a column reference for offices organising
 * their data, not a file the wizard accepts. The "Reference only" badge that
 * used to say so per pill is gone (founder note 34) — the section body carries
 * the caveat once, in a full sentence.
 */
export const TemplateDownloads = () => {
  const t = useTranslations("property.import")
  const [busy, setBusy] = useState<ImportType | null>(null)

  const take = async (type: ImportType) => {
    setBusy(type)
    try {
      const base64 = await downloadTemplate(type)
      downloadXlsx(`lucent-${type}-template.xlsx`, base64)
    } catch {
      toast.error(t("template.failed"))
    } finally {
      setBusy(null)
    }
  }

  return (
    /* Centred pills, not a start-ragged two-column grid (note 64): each
       template is a content-width pill and the row-set centres within its
       section, matching the wizard's type pills above — one alignment for
       the whole import/export page. */
    <ul className="flex flex-wrap justify-center gap-2">
      {ALL_TYPES.map((type) => {
        return (
          <li key={type} className="max-w-full">
            <Button
              variant="outline"
              size="default"
              className="h-auto max-w-full gap-2.5 py-2.5 text-start"
              onClick={() => take(type)}
              disabled={busy === type}
            >
              <FileSpreadsheetIcon aria-hidden className="text-muted-foreground" />
              <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                {/* No "Reference only" badge (founder note 34: the pills are
                    gone entirely) — the section's own body copy carries the
                    header-only caveat, and a tag on four of seven pills read
                    as clutter, not information. */}
                <span className="flex items-center gap-2">{t(`types.${type}`)}</span>
              </span>
              <DownloadIcon aria-hidden className="text-muted-foreground" />
            </Button>
          </li>
        )
      })}
    </ul>
  )
}
