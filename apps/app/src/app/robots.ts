import type { MetadataRoute } from "next"

/**
 * The platform is a private workspace on customer subdomains — nothing here
 * is for a search index. Disallow is the first layer (crawlers never fetch a
 * page); the root layout's meta noindex stays as the second, covering any
 * crawler that ignores robots.txt. Share links (/s/[token]) are bearer-token
 * URLs and carry their own noindex + an X-Robots-Tag on the PDF sibling.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", disallow: "/" },
  }
}
