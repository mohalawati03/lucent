import Link from "next/link"
import { DownloadIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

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
import { createServerSupabase } from "@/lib/supabase/server"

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
 * The landlord's document list (§9, §15). A server component that reads the
 * documents table under the caller's own RLS: documents_owner_portal_select
 * (0006) admits only rows the office marked visible_to_owner, not soft-deleted,
 * that hang off an entity this owner may reach (their owner record, a building
 * they hold a share in, a unit/expense/contract within it — app
 * .document_visible_to_owner). An owner never sees another owner's document, and
 * a part-owner sees the building's shared documents but no money is implied by a
 * file. The bytes are served through a short-lived signed URL by the download
 * route, never from here and never from a public bucket. Newest first.
 *
 * The query is untouched by the redress; only the shape it lands in changed. It
 * is the office's register now — `ui/table` on the borderless plane — instead of
 * a stack of glyph cards the rest of the workspace has no other use for.
 *
 * ── the row's action is a real button, not a hover reveal ───────────────────
 * `TableActionsCell` keeps its control at opacity-0 until a pointer or a
 * keyboard reaches it, which is right for an overflow menu on a row whose main
 * job is to be read. Here the download IS the row's job, so it stands in a plain
 * cell and is always visible. The label collapses to the icon below sm, where the
 * column would otherwise take a third of the screen; the icon keeps its name for
 * a screen reader either way.
 */
export const DocumentList = async () => {
  const [locale, t] = await Promise.all([
    resolveLocale(),
    getTranslations("portal.owner"),
  ])

  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("documents")
    .select("id, file_name, category, uploaded_at")
    .is("deleted_at", null)
    .order("uploaded_at", { ascending: false })

  if (error) console.error("[portal:owner:documents]", error.message)

  const documents = (data ?? []) as DocumentRow[]

  return (
    <Table label={t("documents.title")} surface="plane">
      <TableHeader>
        <TableRow interactive={false}>
          <TableHead>{t("documents.cols.document")}</TableHead>
          <TableHead numeric className="md:w-36 max-sm:hidden">
            {t("documents.cols.uploaded")}
          </TableHead>
          <TableHead align="end" className="w-16 sm:w-32">
            <span className="sr-only">{t("documents.download")}</span>
          </TableHead>
        </TableRow>
      </TableHeader>

      {documents.length === 0 ? (
        <TableEmpty
          colSpan={3}
          title={t("documents.emptyTitle")}
          body={t("documents.emptyBody")}
        />
      ) : (
        <TableBody>
          {documents.map((d) => (
            <TableRow key={d.id}>
              <TableCell className="min-w-0">
                <span
                  dir="auto"
                  title={d.file_name}
                  className="block truncate font-medium text-foreground"
                >
                  {d.file_name}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {KNOWN_CATEGORIES.has(d.category)
                    ? t(`documentCategory.${d.category}`)
                    : d.category}
                  {/* The date rides here at the width where its own column has
                      stepped out, so a phone never loses it. */}
                  <span className="numeric sm:hidden">
                    {" · "}
                    {formatDate(d.uploaded_at, locale)}
                  </span>
                </span>
              </TableCell>
              <TableCell numeric muted nowrap className="max-sm:hidden">
                {formatDate(d.uploaded_at, locale)}
              </TableCell>
              <TableCell align="end">
                <Button asChild variant="outline" size="sm">
                  <Link href={`/owner/documents/${d.id}/file`}>
                    <DownloadIcon aria-hidden />
                    <span className="sr-only sm:not-sr-only">
                      {t("documents.download")}
                    </span>
                  </Link>
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      )}
    </Table>
  )
}
