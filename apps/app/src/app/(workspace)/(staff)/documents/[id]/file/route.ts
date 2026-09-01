import { NextResponse } from "next/server"

import { requireProductRole } from "@/lib/auth"
import { signDocument } from "@/lib/storage/documents"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The staff-side signed-URL hop for one office document (§15: "Serve documents
 * through short-lived signed URLs only, never a public bucket"):
 *   GET /property/documents/{id}/file
 *
 * The metadata row is loaded under documents_staff_select (0006), which admits
 * only the caller's own organisation; a guessed or cross-org id returns nothing
 * and 404s. The bytes are then handed back as a redirect to a short-lived
 * signed URL — the storage SELECT policy (0022) re-proves the org prefix under
 * the caller's session — so a copied link dies within minutes. Seeded demo
 * metadata has no bytes behind it, so signing degrades to a 404 rather than a
 * broken page.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type Params = { params: Promise<{ id: string }> }

export const GET = async (_request: Request, { params }: Params) => {
  const { id } = await params

  // Identity before any data touch: staff+ in the property product, or redirect.
  await requireProductRole("property", "staff")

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
