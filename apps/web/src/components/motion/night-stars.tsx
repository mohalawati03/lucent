/* Deterministic per-star randomness (mulberry32-style hash): pure, so the
   render is idempotent and the server and client always agree. */
function seeded(seed: number) {
  let t = seed + 0x6d2b79f5
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/* How many independently-breathing layers the field is dealt into. */
const GROUPS = 5

/**
 * A field of stars that fade on and off, the layers each on their own rhythm.
 * Positions and brightnesses are hashed from the star index — stable across
 * renders and identical on server and client.
 *
 * PAINTED, NOT BUILT. The obvious way to write this is one absolutely
 * positioned <span> per star, each carrying its own infinite opacity
 * animation. That is what this component used to do, and at the 340 stars the
 * footer asks for it was the single most expensive thing on the whole site:
 * 340 live animations, 340 composited layers, running forever whether or not
 * the footer was anywhere near the viewport. Measured, it cost the page about
 * 75fps — scrolling the home page sat at 36fps and rose to 111 the moment
 * those animations were switched off.
 *
 * So the stars are dealt into GROUPS layers instead, and each layer paints ITS
 * stars as a stack of tiny radial-gradients in one background-image. Every
 * star keeps its own position and its own peak brightness (baked into the
 * gradient's alpha); what it gives up is a private rhythm — it now breathes
 * with the four or five dozen others in its layer. Five overlapping rhythms
 * still read as a sky that is alive rather than a sky that is blinking in
 * unison, and the cost falls from 340 animations to five.
 */
export function NightStars({
  count = 90,
  className,
}: {
  count?: number
  className?: string
}) {
  /* Each group collects every count-th star, so the groups interleave across
     the sky rather than each owning a patch of it — no visible banding when a
     layer is at the dim end of its cycle. */
  const groups = Array.from({ length: GROUPS }, () => [] as string[])

  for (let i = 0; i < count; i += 1) {
    const left = (seeded(i * 5 + 1) * 100).toFixed(2)
    const top = (seeded(i * 5 + 2) * 100).toFixed(2)
    const radius = seeded(i * 5 + 3) < 0.25 ? 1.25 : 0.9
    const peak = (seeded(i * 5 + 6) * 0.6 + 0.3).toFixed(2)

    groups[i % GROUPS].push(
      `radial-gradient(circle ${radius}px at ${left}% ${top}%, rgb(255 255 255 / ${peak}) 0 55%, transparent 100%)`
    )
  }

  return (
    <div aria-hidden="true" className={className}>
      {groups.map((star, index) => (
        <span
          key={index}
          className="star-layer"
          style={
            {
              backgroundImage: star.join(", "),
              /* spread across 2.6–5.4s with staggered starts: the layers
                 never crest together, which is what sells it as a sky */
              "--star-duration": `${(2.6 + index * 0.7).toFixed(1)}s`,
              "--star-delay": `${(index * 0.9).toFixed(1)}s`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  )
}
