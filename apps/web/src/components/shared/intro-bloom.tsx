/**
 * The site spawns from light: on every full page load a veil covers the page
 * while a bright core blooms outward from the center, then both dissolve.
 * Pure CSS (server component, zero JS) — plays pre-hydration and is fully
 * removed via a visibility keyframe when done. Hidden under reduced motion.
 */
export function IntroBloom() {
  return (
    <div aria-hidden="true" className="intro-bloom pointer-events-none fixed inset-0 z-[100]">
      <div className="intro-bloom-veil bg-background absolute inset-0" />
      <div className="intro-bloom-core absolute inset-0 m-auto size-44 rounded-full bg-[radial-gradient(closest-side,var(--shimmer),var(--glow-1)_55%,transparent)] blur-2xl" />
    </div>
  )
}
