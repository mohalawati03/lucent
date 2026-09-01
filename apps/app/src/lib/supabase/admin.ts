import { createClient, type SupabaseClient } from "@supabase/supabase-js"

import { publicEnv, serviceRoleKey } from "@/lib/env"

let cached: SupabaseClient | null = null

/**
 * Bypasses RLS, so it has exactly one job today: resolving a host to an
 * organisation before anyone is signed in. `anon` holds a grant on nothing
 * (see 0006_rls.sql), so this lookup cannot be done with the anon key.
 *
 * The usual bundler guard would be `import "server-only"`, but that package is
 * not a dependency here and it is designed for the React server layer, which
 * the proxy, this module's main caller, does not run in. The guard is
 * therefore explicit, backed by the fact that SUPABASE_SERVICE_ROLE_KEY is not
 * a NEXT_PUBLIC_ name and so can never be inlined into a browser bundle.
 */
export const createAdminClient = (): SupabaseClient => {
  if (typeof window !== "undefined") {
    throw new Error("The Supabase service-role client must never run in the browser")
  }

  cached ??= createClient(publicEnv().supabaseUrl, serviceRoleKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return cached
}
