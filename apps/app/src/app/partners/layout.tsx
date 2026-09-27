import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Lucent Partners",
  robots: { index: false, follow: false },
}

/**
 * partners.<root> (0047). Two dresses beneath this: the signed-in portal's
 * band-and-page ((portal)/layout) and the front door's full-bleed field and
 * card, the workspace login's own ((auth)/shell).
 */
export default function PartnersRootLayout({ children }: { children: React.ReactNode }) {
  return children
}
