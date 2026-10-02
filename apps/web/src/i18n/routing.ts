import { defineRouting } from "next-intl/routing"

export const routing = defineRouting({
  locales: ["en", "ar"],
  /* Arabic first (the Oct 2026 spec): the language a crawler or a visitor
     with no stated preference gets, and the x-default of every hreflang
     set. A browser that asks for English still lands on /en. */
  defaultLocale: "ar",
  /* The site's only cookie. Secure so it never rides plain http; sameSite
     lax is the next-intl default, restated here so the whole contract is
     visible in one place. */
  localeCookie: {
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
  },
})

export type Locale = (typeof routing.locales)[number]
