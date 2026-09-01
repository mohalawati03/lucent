/**
 * Page-entrance motion for the tenant and owner portals (Phase 5) — the same
 * 180ms fade-settle the staff workspace gets, remounted per navigation.
 * Opacity/transform only, server-rendered, killed by the global reduced-motion
 * switch. See (staff)/template.tsx for the full rationale.
 */
export default function PortalsTemplate({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    /* lg:h-full + min-h-0, matching the staff template now that the portals
       wear the same viewport-locked shell: they hand the scroller's height cap
       down to the page. A page taller than the region overflows this box and
       the layout's <main> still scrolls it — the safety valve is unchanged. */
    <div className="animate-in fade-in-0 slide-in-from-bottom-1 lg:h-full lg:min-h-0">
      {children}
    </div>
  )
}
