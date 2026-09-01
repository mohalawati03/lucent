/**
 * Client navigation instrumentation (Next 15.3+). The App Router has no router
 * events, and useLinkStatus is per-link, so this hook is the one place that
 * hears every route transition the instant it starts — before the server has
 * answered. It only rebroadcasts as a DOM event; the RouteProgress island in
 * the root layout owns the visible bar and decides when the trip is over.
 */
export function onRouterTransitionStart(url: string) {
  window.dispatchEvent(
    new CustomEvent("lucent:route-start", { detail: { url } })
  )
}
