import { resolveLocale } from "@/i18n/locale"
import { listNotifications } from "@/lib/notifications/actions"

import { NotificationCenter } from "./notification-center"

/**
 * The header entry point for the notification centre (§8.13). A server component
 * so the first paint already carries the caller's unread count and their most
 * recent notifications — read under their own session, so RLS scopes them to
 * self — which the client panel then keeps fresh. Rendered next to the search
 * box in the workspace header.
 */
export const NotificationBell = async () => {
  const [locale, { items, unread }] = await Promise.all([
    resolveLocale(),
    listNotifications(),
  ])

  return <NotificationCenter initialItems={items} initialUnread={unread} locale={locale} />
}
