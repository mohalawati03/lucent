import { defineRouting } from "next-intl/routing"

export const routing = defineRouting({
  locales: ["en", "ar"],
  defaultLocale: "en",
  /* The site's only cookie. Secure so it never rides plain http; sameSite
     lax is the next-intl default, restated here so the whole contract is
     visible in one place. */
  localeCookie: {
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
  },
})

export type Locale = (typeof routing.locales)[number]
