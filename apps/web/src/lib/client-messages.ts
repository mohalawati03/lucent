import type { AbstractIntlMessages } from "next-intl"

/**
 * The message namespaces CLIENT components read (every useTranslations call
 * lives in a "use client" file; server components use getTranslations and
 * need nothing shipped). The layout used to hand the whole dictionary to the
 * browser — 129 KB of Arabic embedded in every page — which a slow phone
 * downloads before it can paint. Add a namespace here when a client
 * component starts reading it; a missing one fails loudly in development.
 */
export const CLIENT_NAMESPACES = [
  "common",
  "nav",
  "footer",
  "cookies",
  "chat",
  "products",
  "bookDemo",
  "pricing.calculator",
  "contact.form",
  "contact.success",
  "faq.groups",
  "about.timeline",
  "property",
  "referral.hero",
  "subscribe",
] as const

/** Copies only the named (dotted) paths out of the full messages. */
export function pickClientMessages(messages: AbstractIntlMessages): AbstractIntlMessages {
  const picked: Record<string, unknown> = {}
  for (const path of CLIENT_NAMESPACES) {
    const keys = path.split(".")
    let source: unknown = messages
    for (const key of keys) source = (source as Record<string, unknown> | undefined)?.[key]
    if (source === undefined) continue
    let target = picked
    for (const key of keys.slice(0, -1)) {
      target[key] = (target[key] as Record<string, unknown> | undefined) ?? {}
      target = target[key] as Record<string, unknown>
    }
    target[keys[keys.length - 1]] = source
  }
  return picked as AbstractIntlMessages
}
