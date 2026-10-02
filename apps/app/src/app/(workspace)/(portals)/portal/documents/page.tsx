import type { Metadata } from "next"
import Link from "next/link"
import { DownloadIcon, FileTextIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { PageHeader } from "@/components/shared/page-header"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { resolveLocale } from "@/i18n/locale"
import { formatDate } from "@/lib/format"
import { requirePortalContext } from "@/lib/portal/tenant-context"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("portal.tenant")
  return { title: t("documents.title") }
}

type DocumentRow = {
  id: string
  file_name: string
  category: string
  uploaded_at: string
}

const KNOWN_CATEGORIES = new Set([
  "contract",
  "id_copy",
  "cheque_image",
  "receipt",
  "invoice",
  "photo",
  "kroki",
  "title_deed",
  "other",
])

/**
 * THE DOCUMENTS THE OFFICE HAS SHARED — the workspace's own file table.
 *
 * The read is unchanged: documents_tenant_portal_select (0006) admits only rows
 * that are visible_to_tenant, not soft-deleted, and hang off an entity the
 * caller may reach. The BYTES are still served through a signed URL by the
 * download route and never from here. Newest first.
 *
 * The one place the office's colour appears on this page is the file glyph's
 * wash (§6 white-label) — kept from the card list it replaces, because a table
 * of grey filenames is the one screen a tenant opens looking for their own
 * contract, and the brand circle is what makes a row scannable.
 *
 * The download keeps a 44px target at every width: below sm the word comes off
 * the button and moves into its aria-label, which is the only thing that
 * changes on a phone.
 */
export default async function TenantDocuments() {
  const [locale, t, ctx] = await Promise.all([
    resolveLocale(),
    getTranslations("portal.tenant"),
    requirePortalContext(),
  ])

  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("documents")
    .select("id, file_name, category, uploaded_at")
    .is("deleted_at", null)
    .order("uploaded_at", { ascending: false })

  if (error) console.error("[portal:documents]", error.message)

  const documents = (data ?? []) as DocumentRow[]

  void ctx // resolved for the guard; the list reads under RLS.

  const categoryLabel = (category: string) =>
    KNOWN_CATEGORIES.has(category) ? t(`documentCategory.${category}`) : category

  return (
    <div className="flex w-full flex-col">
      <PageHeader title={t("documents.title")} titleHidden rule={false} />

      <Table label={t("documents.title")} minWidth="34rem" surface="plane">
        <TableHeader>
          <TableRow interactive={false}>
            <TableHead>{t("documents.cols.file")}</TableHead>
            <TableHead className="max-md:hidden">
              {t("documents.cols.category")}
            </TableHead>
            <TableHead className="max-md:hidden">{t("documents.cols.added")}</TableHead>
            <TableHead
              className="w-px"
              align="end"
              aria-label={t("documents.download")}
            />
          </TableRow>
        </TableHeader>

        {documents.length === 0 ? (
          <TableEmpty
            colSpan={4}
            title={t("documents.emptyTitle")}
            body={t("documents.emptyBody")}
          />
        ) : (
          <TableBody>
            {documents.map((d) => (
              <TableRow key={d.id}>
                <TableCell>
                  <span className="flex min-w-0 items-center gap-3">
                    {/* The file glyph rides the org's wash (§6 white-label): the
                        one place a document row shows the office's colour. */}
                    <span
                      aria-hidden
                      className="flex size-9 shrink-0 items-center justify-center rounded-circle bg-brand-wash"
                    >
                      <FileTextIcon className="size-4 text-brand-ink" />
                    </span>
                    <span className="min-w-0">
                      <span className="block break-words font-medium">
                        {d.file_name}
                      </span>
                      {/* The two columns that step out below md, folded back
                          into the cell that keeps their place. */}
                      <span className="block text-xs text-muted-foreground md:hidden">
                        {categoryLabel(d.category)}
                        {" · "}
                        <span className="numeric">
                          {formatDate(d.uploaded_at, locale)}
                        </span>
                      </span>
                    </span>
                  </span>
                </TableCell>
                <TableCell muted className="max-md:hidden">
                  {categoryLabel(d.category)}
                </TableCell>
                <TableCell numeric muted className="max-md:hidden">
                  {formatDate(d.uploaded_at, locale)}
                </TableCell>
                <TableCell align="end">
                  <Button asChild variant="ghost" size="sm" className="text-brand-ink">
                    {/* aria-label carries the word at every width; below sm the
                        word itself comes off the button rather than into an
                        sr-only span, which would escape the surface's clip and
                        widen the document on a phone. */}
                    <Link
                      href={`/portal/documents/${d.id}/file`}
                      aria-label={t("documents.download")}
                    >
                      <DownloadIcon aria-hidden />
                      <span className="max-sm:hidden">{t("documents.download")}</span>
                    </Link>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        )}
      </Table>
    </div>
  )
}
