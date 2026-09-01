import { publicEnv } from "@/lib/env"

/**
 * Where the suite is sold. The workspace links out to it, never inward.
 *
 * A function rather than a constant because publicEnv() reads the environment
 * lazily and throws on a missing value: at module scope that throw would land
 * during `next build` instead of on the request that needed it. Reading
 * process.env here directly, with a fallback, meant a misconfigured deployment
 * silently pointed every "powered by" link at the wrong domain.
 */
export const lucentSuiteUrl = (): string => {
  const { protocol, rootDomain } = publicEnv()
  return `${protocol}://${rootDomain}`
}
