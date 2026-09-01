import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { DocumentList } from "@/components/portal/owner/documents/document-list"
import { PageHeader } from "@/components/shared/page-header"
import { requirePortalOwner } from "@/lib/auth"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("portal.owner")
  return { title: t("documents.title") }
}

/**
 * The documents the office shared with this landlord — a collection page, in the
 * office's own shape.
 *
 * `titleHidden` and no rule, exactly as every staff list now opens: the chrome
 * prints "Documents" at 32px above this line, so the page's own <h1> was the
 * same word twice, and the founder's design parts its bands with the canvas
 * rather than a hairline. The heading stays in the document outline and leaves
 * the screen. The old context line goes with the rule for the same reason it
 * went from the staff lists (note 58): "Copies the office has shared with you"
 * under a header that already says Documents is a sentence nobody reads twice.
 */
export default async function OwnerDocuments() {
  const [t] = await Promise.all([
    getTranslations("portal.owner"),
    // Identity before any data touch (§9, §15). The layout guards too; a page
    // reasserting it is defence in depth, and RLS is the real boundary.
    requirePortalOwner(),
  ])

  return (
    <div className="flex w-full flex-col">
      <PageHeader title={t("documents.title")} titleHidden rule={false} />
      <div className="min-w-0">
        <DocumentList />
      </div>
    </div>
  )
}
