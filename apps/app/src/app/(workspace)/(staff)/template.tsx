/**
 * Page-entrance motion for the whole staff workspace (Phase 5, "more
 * transition animations"). A template remounts on every navigation, so each
 * page — and each settings-tab switch, since the tabs are routes — arrives
 * with the house fade-settle: opacity + a 0.25rem rise, 180ms, breathing not
 * traveling. Server-rendered CSS animation, no client JS, and the content is
 * in the DOM from the first byte (opacity/transform only), so nothing blocks
 * or reflows first paint. The global reduced-motion kill-switch in globals.css
 * collapses it to an instant appearance.
 */
export default function StaffTemplate({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    /* lg:h-full + min-h-0 hand the scroller's height cap down to pages
       that lock to the viewport (the dashboard); pages taller than the
       region simply overflow this box and the layout scroller still
       scrolls them — the safety valve is unchanged. */
    <div className="animate-in fade-in-0 slide-in-from-bottom-1 lg:h-full lg:min-h-0">
      {children}
    </div>
  )
}
