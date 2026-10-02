import type { MetadataRoute } from "next"

/**
 * The platform is a private workspace on customer subdomains — nothing here
 * is for a search index. Disallow is the first layer (crawlers never fetch a
 * page); the root layout's meta noindex stays as the second, covering any
 * crawler that ignores robots.txt. Share links (/s/[token]) are bearer-token
 * URLs and carry their own noindex + an X-Robots-Tag on the PDF sibling.
 *
 * The one exception is the office's public listings site (/listings, 0061):
 * properties for sale are meant to be found, and the link-preview crawlers
 * that honour this file need to read a listing to draw its card. The longer
 * Allow rule wins over the blanket Disallow for that path and nothing else.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/listings", disallow: "/" },
  }
}
