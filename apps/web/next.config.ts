import type { NextConfig } from "next"
import createNextIntlPlugin from "next-intl/plugin"

const withNextIntl = createNextIntlPlugin()

const nextConfig: NextConfig = {
  // OneDrive keeps corrupting Turbopack's on-disk cache database mid-write
  // (recurring "turbo-persistence" panics + EBUSY build failures). Trading
  // warm-start speed for stability until the repo moves out of OneDrive.
  experimental: {
    turbopackFileSystemCacheForDev: false,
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
    ]
  },
}

export default withNextIntl(nextConfig)
