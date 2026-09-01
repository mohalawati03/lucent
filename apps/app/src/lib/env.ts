import { z } from "zod"

/**
 * Environment is read lazily, not at module load. `next build` runs in CI
 * without .env.local, and a missing value should fail the request that needs
 * it rather than the whole build.
 */

const publicSchema = z.object({
  supabaseUrl: z.url(),
  supabaseAnonKey: z.string().min(1),
  rootDomain: z.string().min(1),
  protocol: z.enum(["http", "https"]),
})

export type PublicEnv = z.infer<typeof publicSchema>

let cachedPublic: PublicEnv | null = null

/** The .env name behind each schema field, for messages a human has to act on. */
const ENV_NAMES: Record<string, string> = {
  supabaseUrl: "NEXT_PUBLIC_SUPABASE_URL",
  supabaseAnonKey: "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  rootDomain: "NEXT_PUBLIC_ROOT_DOMAIN",
  protocol: "NEXT_PUBLIC_APP_PROTOCOL",
}

/**
 * Which variables are missing, without throwing. The proxy runs before any page
 * exists, so a throw there returns a bodiless 500 and the browser shows a blank
 * white screen: the one failure mode nobody can debug. This lets it answer with
 * a page that names what to set instead.
 */
export const missingPublicEnv = (): string[] => {
  if (cachedPublic) return []

  const parsed = publicSchema.safeParse(readPublicEnv())
  if (parsed.success) return []

  return [
    ...new Set(parsed.error.issues.map((issue) => ENV_NAMES[String(issue.path[0])] ?? String(issue.path[0]))),
  ]
}

/**
 * The literals must stay written out: Next only inlines `process.env.X` where it
 * can see the whole property access, so a computed key reads as undefined in the
 * browser bundle.
 */
const readPublicEnv = () => ({
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  rootDomain: process.env.NEXT_PUBLIC_ROOT_DOMAIN?.toLowerCase(),
  protocol: process.env.NEXT_PUBLIC_APP_PROTOCOL ?? "https",
})

/**
 * Safe in a browser bundle: every value here is a NEXT_PUBLIC_ name, and the
 * anon key grants nothing on its own because RLS is forced on every table.
 */
export const publicEnv = (): PublicEnv => {
  if (cachedPublic) return cachedPublic

  const parsed = publicSchema.safeParse(readPublicEnv())

  if (!parsed.success) {
    throw new Error(
      `Missing or invalid public environment: ${missingPublicEnv().join(", ")}. See .env.example.`
    )
  }

  cachedPublic = parsed.data
  return cachedPublic
}

/**
 * Server-side only. The name is deliberately not NEXT_PUBLIC_, so Next
 * replaces this expression with undefined in any browser bundle and the throw
 * below fires instead of a key shipping to the client.
 */
export const serviceRoleKey = (): string => {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set. See .env.example.")
  }
  return key
}

/**
 * The absolute origin of the current request, for magic-link redirect URLs.
 * Derived from the forwarded host rather than a configured base URL, because
 * every organisation reaches the app on its own subdomain or custom domain
 * and the link must come back to the one they started from.
 */
export const requestOrigin = (headers: Headers): string => {
  const host = headers.get("x-forwarded-host") ?? headers.get("host")
  if (!host) throw new Error("Cannot determine the request origin: no host header")

  const protocol = headers.get("x-forwarded-proto")?.split(",")[0].trim() ?? publicEnv().protocol
  return `${protocol}://${host}`
}
