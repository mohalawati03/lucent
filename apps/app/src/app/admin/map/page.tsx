import { MapLoader } from "@/components/map/map-loader"
import { transcriptionConfigured } from "@/lib/map/server"

/**
 * THE OMAN BUILDINGS MAP (0067) — Lucent's field survey, pinned from a car.
 * The admin layout above has already refused anyone but Lucent's admin with
 * two-factor; the map covers the whole screen on top of the desk.
 */
export default function AdminMapPage() {
  return <MapLoader transcription={transcriptionConfigured()} />
}
