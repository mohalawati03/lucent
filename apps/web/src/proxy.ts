import createMiddleware from "next-intl/middleware"
import { routing } from "./i18n/routing"

export default createMiddleware(routing)

export const config = {
  // Skip API routes, Next.js internals, Vercel internals, static files, and
  // extensionless metadata image routes (which must not be locale-redirected)
  matcher: "/((?!api|trpc|_next|_vercel|opengraph-image|apple-icon|.*\\..*).*)",
}
