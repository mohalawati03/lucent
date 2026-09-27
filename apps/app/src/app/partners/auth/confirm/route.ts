import type { EmailOtpType } from "@supabase/supabase-js"
import { NextResponse, type NextRequest } from "next/server"

import { requestOrigin } from "@/lib/env"
import { createAdminClient } from "@/lib/supabase/admin"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * Where a partner's emailed link lands (0047): the confirmation link after
 * signup (or its resend), and the password-reset link. The token is verified
 * here, on the server, which signs the partner in; a confirmation then stamps
 * the partner record verified, and a reset goes on to choose a new password.
 */
export const dynamic = "force-dynamic"

const TYPES = new Set<EmailOtpType>(["signup", "magiclink", "recovery"])

export async function GET(request: NextRequest) {
  const origin = requestOrigin(request.headers)
  const params = request.nextUrl.searchParams
  const tokenHash = params.get("token_hash")
  const type = params.get("type") as EmailOtpType | null

  if (!tokenHash || !type || !TYPES.has(type)) {
    return NextResponse.redirect(`${origin}/partners/login?error=link`)
  }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
  if (error || !data.user) {
    return NextResponse.redirect(`${origin}/partners/login?error=link`)
  }

  if (type === "recovery") {
    return NextResponse.redirect(`${origin}/partners/reset`)
  }

  const { error: markError } = await createAdminClient().rpc("affiliate_mark_verified", {
    p_user: data.user.id,
  })
  if (markError) console.error("[partners:confirm]", markError.message)
  return NextResponse.redirect(`${origin}/partners`)
}
