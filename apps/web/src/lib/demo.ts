/**
 * Where the live demo lives (founder, 2026-09-27): the platform's reserved
 * demo host, which opens on a role picker instead of a sign-in form and gives
 * every visitor a private, throwaway copy of the Al Manara office.
 * NEXT_PUBLIC_DEMO_URL overrides it; local development points at the
 * platform's dev server on demo.lvh.me.
 */
export const demoBaseUrl = (): string => {
  const configured = process.env.NEXT_PUBLIC_DEMO_URL?.trim().replace(/\/+$/, "")
  if (configured) return configured
  return process.env.NODE_ENV === "development"
    ? "http://demo.lvh.me:3001"
    : "https://demo.lucentsuite.com"
}

/** The picker, in the visitor's language. */
export const demoUrl = (locale: string): string =>
  `${demoBaseUrl()}/login?lang=${locale === "ar" ? "ar" : "en"}`

/**
 * The referral programme's partner portal (0047) — its own reserved host on
 * the platform. NEXT_PUBLIC_PARTNERS_URL overrides it.
 */
export const partnersBaseUrl = (): string => {
  const configured = process.env.NEXT_PUBLIC_PARTNERS_URL?.trim().replace(/\/+$/, "")
  if (configured) return configured
  return process.env.NODE_ENV === "development"
    ? "http://partners.lvh.me:3001"
    : "https://partners.lucentsuite.com"
}

export const partnersUrl = (path: "signup" | "login", locale: string): string =>
  `${partnersBaseUrl()}/partners/${path}?lang=${locale === "ar" ? "ar" : "en"}`
