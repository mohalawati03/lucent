import type { NextConfig } from "next"
import createNextIntlPlugin from "next-intl/plugin"

const withNextIntl = createNextIntlPlugin()

const nextConfig: NextConfig = {
  // BUILD AND DEV NEVER SHARE A FOLDER (grafted from apps/app after the same
  // disease finally bit this app too: a production build unlinking
  // .next/static while next dev held it open died with EPERM under OneDrive
  // - and, worse, the failed build was piped through tail once and its exit
  // code vanished, so a push went out on a red build. Locally the build
  // writes .next-build and the dev server keeps .next; on Vercel, which has
  // neither a dev server nor a sync client and looks for .next by name, the
  // split switches itself off. See apps/app/next.config.ts for the original.
  distDir: process.env.NODE_ENV === "production" && !process.env.VERCEL ? ".next-build" : ".next",
  // OneDrive keeps corrupting Turbopack's on-disk cache database mid-write
  // (recurring "turbo-persistence" panics + EBUSY build failures). Trading
  // warm-start speed for stability until the repo moves out of OneDrive.
  experimental: {
    turbopackFileSystemCacheForDev: false,
  },
  // Security headers, owned in-repo rather than inherited from platform
  // defaults. Vercel already 308s http->https and serves a bare HSTS; this
  // adds includeSubDomains and the anti-clickjacking/sniffing set. The
  // marketing site is never legitimately framed, reads no camera/mic/
  // location, and leaks at most origins in referrers.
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
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ]
  },
  // Legacy suite-era URLs. The site pivoted from a multi-system suite to a
  // single product; /solutions and /solutions/property now live at /product.
  // These run before the next-intl middleware, and the bare (locale-less)
  // sources jump straight to /en/... so old links avoid a redirect chain
  // through the locale middleware. Query strings are preserved by Next.
  async redirects() {
    return [
      {
        source: "/:locale(en|ar)/solutions/property",
        destination: "/:locale/product",
        permanent: true,
      },
      {
        source: "/:locale(en|ar)/solutions",
        destination: "/:locale/product",
        permanent: true,
      },
      {
        source: "/solutions/property",
        destination: "/en/product",
        permanent: true,
      },
      {
        source: "/solutions",
        destination: "/en/product",
        permanent: true,
      },
      // /pricing (2–3 Oct 2026 only) lands on the product page's pricing section.
      // Temporary on purpose: the address may be given its own page again.
      { source: "/:locale(en|ar)/pricing", destination: "/:locale/product#pricing", permanent: false },
      { source: "/pricing", destination: "/product#pricing", permanent: false },
    ]
  },
  // ADDRESSES FROM THE 2–3 OCT 2026 REWRITE, SERVED BY THE PAGES THEY STOOD IN
  // FOR. That rewrite answered /product, /referral and the three policy pages
  // with PERMANENT redirects to /features, /affiliate and /legal/*, and
  // browsers keep a permanent redirect. Sending those new addresses back with
  // a redirect would bounce such a browser between the two forever, so each
  // one simply shows its old page in place. (The partner portal links to
  // /affiliate too.)
  async rewrites() {
    const pairs: [string, string][] = [
      ["features", "product"],
      ["rental", "product"],
      ["sales", "product"],
      ["developers", "product"],
      ["affiliate", "referral"],
      ["live-demo", "demo"],
      ["legal/terms", "terms"],
      ["legal/privacy", "privacy"],
      ["legal/refunds", "refund-policy"],
      ["legal/sla", "terms"],
      ["legal/acceptable-use", "terms"],
      ["legal/dpa", "terms"],
    ]
    return {
      beforeFiles: pairs.map(([from, to]) => ({
        source: `/:locale(en|ar)/${from}`,
        destination: `/:locale/${to}`,
      })),
      afterFiles: [],
      fallback: [],
    }
  },
}

export default withNextIntl(nextConfig)
