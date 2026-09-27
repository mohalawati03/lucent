import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { demoUrl } from "@/lib/demo"

export const metadata: Metadata = { robots: { index: false, follow: false } }

/**
 * /demo — the site's own address for the live demo, so every "Live demo" link
 * stays an internal, locale-aware link, and the demo's real host is written
 * in exactly one place (lib/demo.ts). It carries the visitor's language to
 * the role picker.
 */
export default async function DemoPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  redirect(demoUrl(locale))
}
