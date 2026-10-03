"use client"

import dynamic from "next/dynamic"

/**
 * The map draws with WebGL, reads the phone's position and its IndexedDB
 * outbox: nothing of it can render on the server. Loaded in the browser only,
 * and split from the rest of the admin bundle.
 */
const MapScreen = dynamic(() => import("./map-screen"), { ssr: false })

export function MapLoader({ transcription }: { transcription: boolean }) {
  return <MapScreen transcription={transcription} />
}
