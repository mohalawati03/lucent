import type { Bounds, PinItem, ViewportItem } from "@/lib/map/types"

/**
 * THE MAP PROVIDER SEAM (founder brief §5). The screen talks to this and
 * nothing else, so the drawing library can change without the screen
 * noticing. Today's provider is MapLibre on OpenFreeMap (streets, Arabic
 * labels, no key) with Esri imagery for satellite; a Google Maps provider can
 * be dropped in behind the same five verbs when a key is configured.
 *
 * Zoom is always the STANDARD web-map zoom here — 256-pixel tiles, Google's
 * numbering — whatever the library counts in, so "pins from zoom 15" means
 * the same street-level view on every provider.
 */

export type LayerMode = "map" | "satellite" | "hybrid"

export type MeFix = { lat: number; lng: number; accuracy: number | null; heading?: number | null }

export type MapView = { bounds: Bounds; zoom: number; center: { lat: number; lng: number } }

export interface MapHandle {
  /** What the database returned for the view, plus captures still waiting in the outbox. */
  setItems(items: ViewportItem[], pending: PinItem[]): void
  setSelected(id: string | null): void
  /** The roads already driven (0069), as lines of [lng, lat], under the pins. */
  setTracks(lines: [number, number][][]): void
  /** The drive being recorded right now, drawn stronger. */
  setLiveTrack(pieces: [number, number][][]): void
  setLayer(mode: LayerMode): void
  setHeat(on: boolean): void
  setMe(fix: MeFix | null): void
  flyTo(lat: number, lng: number, zoom?: number): void
  /** Move without animation (follow mode, first fix). */
  jumpTo(lat: number, lng: number, zoom?: number): void
  view(): MapView
  /** Called after the map settles from any move. */
  onView(cb: (view: MapView) => void): () => void
  /** A pin or a cluster was tapped. Clusters zoom in by themselves first. */
  onPick(cb: (item: ViewportItem) => void): () => void
  /** The person moved the map by hand (ends follow mode). */
  onUserMove(cb: () => void): () => void
  resize(): void
  destroy(): void
}
