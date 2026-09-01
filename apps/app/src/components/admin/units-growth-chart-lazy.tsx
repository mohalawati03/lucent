"use client"

import dynamic from "next/dynamic"

import { Skeleton } from "@/components/ui/skeleton"

/**
 * Keeps recharts out of the admin dashboard's first-load bundle (§13): the
 * chart module is fetched only once this mounts, client-side (`ssr: false`).
 * A plain skeleton holds its height until it lands so the page does not reflow.
 * A server component cannot call `next/dynamic({ ssr: false })`, so this thin
 * client module is what the server page imports.
 */
export const UnitsGrowthChart = dynamic(
  () => import("./units-growth-chart").then((m) => m.UnitsGrowthChart),
  {
    ssr: false,
    loading: () => <Skeleton className="w-full" style={{ height: 260 }} />,
  }
)
