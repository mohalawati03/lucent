"use client"

import dynamic from "next/dynamic"

import { WhenNear } from "@/components/shared/deferred"

/* The footer's night sky (a 900-star canvas) loads its code and starts its
   loop only when the visitor scrolls within a screen and a half of it — it
   sits several screens down every page, and starting it at load cost the
   first seconds of every visit on a phone. */
const OrbitalHeroSection = dynamic(
  () => import("@/components/ui/orbital-hero-section").then((m) => m.OrbitalHeroSection),
  { ssr: false }
)

export function FooterSky(props: React.ComponentProps<typeof OrbitalHeroSection>) {
  return (
    <WhenNear className="h-full w-full">
      <OrbitalHeroSection {...props} />
    </WhenNear>
  )
}
