import type { EmailOtpType } from "@supabase/supabase-js"
import { NextResponse, type NextRequest } from "next/server"

import { getPlatformAdmin } from "@/lib/admin"
import { requestOrigin } from "@/lib/env"
import { getOrgContext } from "@/lib/org"
import { isAdminHost } from "@/lib/supabase/org-lookup"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * Where a magic link lands. Supabase sends either a PKCE `code` or, if the
 * project's email template still uses the older form, a `token_hash` and
 * `type`; both are handled so a template change cannot silently break sign-in.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const origin = requestOrigin(request.headers)

  const rawNext = params.get("next") ?? "/"
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/"

  const fail = (code: string) => NextResponse.redirect(`${origin}/login?error=${code}`)

  if (params.get("error")) return fail("link")

  const supabase = await createServerSupabase()
  const code = params.get("code")
  const tokenHash = params.get("token_hash")
  const type = params.get("type") as EmailOtpType | null

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (error) return fail("link")
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
    if (error) return fail("link")
  } else {
    return fail("link")
  }

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return fail("link")

  // The reserved admin host resolves no organisation, so the org gate below
  // could only fail("server") — AFTER the exchange above already established a
  // session, which would leave a live session parked behind an error screen.
  // Password sign-in never lands here (the login action's admin arm answers
  // it), but the path is reachable on this host since the proxy exempted
  // /auth/*, so it is resolved the way the surface itself resolves authority:
  // the roster or nothing. An admin still meets the layout's 2FA gate at /.
  if (isAdminHost(request.headers.get("x-forwarded-host") ?? request.headers.get("host"))) {
    const admin = await getPlatformAdmin()
    if (!admin) {
      await supabase.auth.signOut()
      return fail("noAccess")
    }
    return NextResponse.redirect(`${origin}/`)
  }

  const org = await getOrgContext()
  if (!org) return fail("server")

  const { data: profile } = await supabase
    .from("users")
    .select("org_id, is_active")
    .eq("id", user.id)
    .maybeSingle()

  // A landlord or tenant has no public.users row (§2 levels 3 and 4): they are
  // reached through portal_user_id, not the users table. So a missing profile is
  // not "no access" until we have also asked whether this is a portal identity of
  // THIS org, and landed them in their portal if so (§10; the landlord portal is
  // step 9 but the landing is honest now). The reads run under the caller's RLS —
  // tenants_portal_select and the owner portal scope admit only their own row.
  if (!profile || profile.org_id !== org.id || !profile.is_active) {
    const [{ data: tenant }, { data: owner }] = await Promise.all([
      supabase
        .from("tenants")
        .select("id")
        .eq("portal_user_id", user.id)
        .eq("org_id", org.id)
        .is("deleted_at", null)
        .maybeSingle(),
      supabase
        .from("owners")
        .select("id")
        .eq("portal_user_id", user.id)
        .eq("org_id", org.id)
        .is("deleted_at", null)
        .maybeSingle(),
    ])

    if (tenant) return NextResponse.redirect(`${origin}/portal`)
    if (owner) return NextResponse.redirect(`${origin}/owner`)
    // 0062: a developer's login has no row it may read directly; the door
    // built for it answers for auth.uid() alone, and the host decides the office.
    const { data: devHome } = await supabase.rpc("developer_portal_home")
    const isDeveloper = Boolean(
      (devHome as { developers?: { org_id: string }[] } | null)?.developers?.some((d) => d.org_id === org.id)
    )
    if (isDeveloper) return NextResponse.redirect(`${origin}/developer`)

    await supabase.auth.signOut()
    return fail("noAccess")
  }

  return NextResponse.redirect(`${origin}${next}`)
}
