"use client"

import dynamic from "next/dynamic"

import { Skeleton } from "@/components/ui/skeleton"

/**
 * The boundary that keeps recharts out of the reports landing's first-load
 * bundle (§13): `./charts` is fetched only once one of these mounts,
 * client-side (`ssr: false`). Until it lands, a skeleton holds each chart's
 * height so the summary band does not reflow. Own boundary, deliberately not
 * the dashboard's — the reports surface must not couple to dashboard chart
 * files.
 *
 * The skeleton heights are the heights the SUMMARY BAND mounts these at (the
 * collections hero is its 220px plot plus its ~24px legend row), because a
 * dynamic `loading` component cannot read the props the real chart will get.
 * A card that mounts a chart at some other height buys one frame of reflow,
 * which is why the band and these numbers move together.
 */

const chartSkeleton = (height: number) => {
  const Loading = () => <Skeleton style={{ height }} className="w-full" />
  Loading.displayName = "OverviewChartSkeleton"
  return Loading
}

export const MiniCollectionsChart = dynamic(
  () => import("./charts").then((m) => m.MiniCollectionsChart),
  { ssr: false, loading: chartSkeleton(244) }
)

export const MiniOccupancyChart = dynamic(
  () => import("./charts").then((m) => m.MiniOccupancyChart),
  { ssr: false, loading: chartSkeleton(170) }
)
