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
 *
 * ON VERCEL IT MUST STAY `.next`. The split above solves a problem that only
 * exists on this machine — a dev server and a build sharing one folder inside
 * OneDrive. A build server has neither: nothing else is running, and there is
 * no sync client to corrupt the write. Vercel, meanwhile, looks for `.next` by
 * name and fails the deployment with "The Next.js output directory .next was
 * not found" when the build quietly wrote somewhere else — which it did, on the
 * first deploy, with every compile step reporting success. `VERCEL` is set on
 * every Vercel build, so the local workaround switches itself off there.
 */
const config = (phase: string): NextConfig => {
  const isBuildOrStart =
    phase === PHASE_PRODUCTION_BUILD || phase === PHASE_PRODUCTION_SERVER
  const onVercel = Boolean(process.env.VERCEL)

  const nextConfig: NextConfig = {
    distDir: isBuildOrStart && !onVercel ? ".next-build" : ".next",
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
    // Security headers for an authenticated, money-adjacent workspace.
    // frame-ancestors 'none' + X-Frame-Options DENY close the clickjacking
    // door (confirm-payment and delete buttons live behind sessions here);
    // HSTS gains includeSubDomains so every customer subdomain is covered
    // from the first visit, not after its own first HTTPS request.
    // camera=(self) stays open because cheque-image-capture uses it.
    async headers() {
      return [
        {
          source: "/(.*)",
          headers: [
            {
              key: "Strict-Transport-Security",
              value: "max-age=63072000; includeSubDomains",
            },
            { key: "X-Frame-Options", value: "DENY" },
            { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
            { key: "X-Content-Type-Options", value: "nosniff" },
            { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
            {
              key: "Permissions-Policy",
              value: "camera=(self), microphone=(), geolocation=()",
            },
          ],
        },
        // The field map (0067) locates the phone and records a voice note.
        // A Permissions-Policy belongs to the DOCUMENT, and a client-side
        // navigation keeps the document it started in — so opening the map
        // from the admin rail kept the overview's `geolocation=()` and every
        // fix came back denied. The whole admin surface (Lucent's own, the
        // only place /admin/* serves) carries the map's policy instead.
        // Listed after the rule above so its policy is the one that wins on
        // these paths (a later match overrides a key).
        {
          source: "/admin",
          headers: [{ key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self)" }],
        },
        {
          source: "/admin/:path*",
          headers: [{ key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self)" }],
        },
      ]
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
