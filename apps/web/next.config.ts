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
      // /product became /features (the Oct 2026 spec): all features, both
      // modules. The suite-era /solutions addresses follow it there directly.
      { source: "/:locale(en|ar)/product", destination: "/:locale/features", permanent: true },
      { source: "/product", destination: "/features", permanent: true },
      {
        source: "/:locale(en|ar)/solutions/property",
        destination: "/:locale/features",
        permanent: true,
      },
      {
        source: "/:locale(en|ar)/solutions",
        destination: "/:locale/features",
        permanent: true,
      },
      {
        source: "/solutions/property",
        destination: "/features",
        permanent: true,
      },
      {
        source: "/solutions",
        destination: "/features",
        permanent: true,
      },
      // The policies moved under /legal (the Oct 2026 spec). Old links — the
      // footer's, the checkout's, anything already shared — land on the new
      // page. A bare path keeps no locale, so the middleware picks the
      // visitor's language after the hop.
      ...(
        [
          ["terms", "terms"],
          ["privacy", "privacy"],
          ["refund-policy", "refunds"],
        ] as const
      ).flatMap(([from, to]) => [
        { source: `/:locale(en|ar)/${from}`, destination: `/:locale/legal/${to}`, permanent: true },
        { source: `/${from}`, destination: `/legal/${to}`, permanent: true },
      ]),
      // the referral programme became the affiliate programme (same spec);
      // ?ref= links keep working on any page, this only moves the page
      { source: "/:locale(en|ar)/referral", destination: "/:locale/affiliate", permanent: true },
      { source: "/referral", destination: "/affiliate", permanent: true },
    ]
  },
}

export default withNextIntl(nextConfig)
