// Note: src/instrumentation-client.ts (route-transition instrumentation) is
// only registered at server start; if it seems inert, restart `next dev`.
import type { NextConfig } from "next"
import { PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants"
import createNextIntlPlugin from "next-intl/plugin"

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts")

/**
 * The config is phase-aware for one reason: `next build` and `next dev` share
 * the same `.next` directory by default, so a production build (which a
 * verification pass runs) overwrites the output a running `next dev` is reading
 * mid-request. Under OneDrive that race corrupts the dev server and it dies
 * with an ENOENT on a manifest file. Giving build and start their own
 * `.next-build` directory means a build can never touch the dev server's, and
 * the two can run at once. Dev keeps plain `.next`.
 */
const config = (phase: string): NextConfig => {
  const isBuildOrStart =
    phase === PHASE_PRODUCTION_BUILD || phase === PHASE_PRODUCTION_SERVER

  const nextConfig: NextConfig = {
    distDir: isBuildOrStart ? ".next-build" : ".next",
    // The workspace is reached at {slug}.lvh.me in dev, so requests and client
    // Server Actions arrive from a subdomain rather than localhost. Without this,
    // Next treats those hosts as cross-origin and blocks _next resources, which
    // stops the page hydrating and every onClick/Server-Action from firing.
    allowedDevOrigins: ["lvh.me", "*.lvh.me"],
    // OneDrive corrupts Turbopack's on-disk cache mid-write; the marketing app
    // hits the same panic. Trading warm-start speed for stability.
    experimental: {
      turbopackFileSystemCacheForDev: false,
    },
    // The single-product flatten moved /property/* to the workspace root.
    // Old URLs live on indefinitely (gateway return URLs, magic links,
    // bookmarks, localStorage recents) and all funnel through these 308s,
    // which run BEFORE middleware/proxy and preserve query strings.
    // Load-bearing forever; never remove.
    async redirects() {
      return [
        { source: "/property", destination: "/", permanent: true },
        { source: "/property/:path*", destination: "/:path*", permanent: true },
      ]
    },
  }

  return withNextIntl(nextConfig)
}

export default config
