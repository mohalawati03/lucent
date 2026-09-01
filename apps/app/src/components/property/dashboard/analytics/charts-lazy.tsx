"use client"

import dynamic from "next/dynamic"

import { Skeleton } from "@/components/ui/skeleton"

/**
 * The boundary that keeps recharts out of the dashboard's first-load bundle
 * (§13). Only ONE chart still needs it — the occupancy trend — since the
 * redesign's bars and donut are hand-drawn from tokens and ship no library at
 * all. `./charts` is client-only (`ssr: false`), so the server payload never
 * carries recharts.
 *
 * PRELOAD: the moment this module evaluates in the browser (during hydration,
 * typically while the analytics cards are still streaming) an idle callback
 * warms the chunk, so by the time the card's HTML arrives the import usually
 * resolves from cache in the same tick and the skeleton barely paints.
 *
 * A server component cannot call `next/dynamic({ ssr: false })`, so this thin
 * client module is what the server band imports and renders.
 */

const loadCharts = () => import("./charts")

if (typeof window !== "undefined") {
  const warm = () => {
    void loadCharts()
  }
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(warm)
  else window.setTimeout(warm, 150)
}

const chartSkeleton = (height: number) => {
  const Loading = () => <Skeleton style={{ height }} className="w-full" />
  Loading.displayName = "ChartSkeleton"
  return Loading
}

export const OccupancyChart = dynamic(
  () => loadCharts().then((m) => m.OccupancyChart),
  { ssr: false, loading: chartSkeleton(200) }
)
