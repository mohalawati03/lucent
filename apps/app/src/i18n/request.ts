import { getRequestConfig } from "next-intl/server"

import { resolveLocale } from "./locale"

/**
 * No `requestLocale` here: the workspace has no locale path segment, so the
 * language comes from the signed-in user instead of the URL (§5).
 */
export default getRequestConfig(async () => {
  const locale = await resolveLocale()

  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
  }
})
