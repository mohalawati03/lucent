import { NextResponse } from "next/server"

import { requirePortalTenant } from "@/lib/auth"
import { signDocument } from "@/lib/storage/documents"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The signed-URL hop for one office document (§15: "Serve documents through
 * short-lived signed URLs only, never a public bucket"):
 *   GET /property/portal/documents/{id}/file
 *
 * The metadata row is loaded under documents_tenant_portal_select (0006), which
 * admits it only when it is visible_to_tenant and hangs off an entity the caller
 * may reach; a guessed id returns nothing and 404s. The bytes are then handed
 * back not as a permanent URL but as a redirect to a short-lived signed one, so
 * the link a tenant might copy is useless within the hour. The demo bucket is
 * empty (metadata with no bytes), so signing degrades to a 404 the list treats
 * as an unavailable download rather than a broken page.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type Params = { params: Promise<{ id: string }> }

export const GET = async (_request: Request, { params }: Params) => {
  const { id } = await params

  // Identity before any data touch: resolve the tenant of this host, or redirect.
  await requirePortalTenant()

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("documents")
    .select("file_url")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()

  const row = data as { file_url: string } | null
  if (!row) return new NextResponse(null, { status: 404 })

  const signed = await signDocument(row.file_url)
  if (!signed) return new NextResponse(null, { status: 404 })

  // A temporary redirect, never cached: the target URL expires, so a cached
  // 30x would point at a dead link within minutes.
  return NextResponse.redirect(signed, {
    status: 307,
    headers: { "cache-control": "private, no-store" },
  })
}
