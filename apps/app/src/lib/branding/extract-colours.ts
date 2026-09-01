/**
 * Client-side brand-colour extraction, shared by the onboarding wizard's logo
 * step and the organisation settings' Branding section so both offer the same
 * "we found these in your logo" swatches from the same maths. Browser-only
 * (canvas + Image): import it from client components.
 */

export type ColourPair = { primary: string; accent: string }

/**
 * Sample the loudest colours from an image. Draws it small, buckets pixels into a
 * coarse colour cube, and ranks buckets by how many pixels they hold weighted up
 * for saturation, so a brand's one strong colour beats the acres of near-white a
 * logo usually sits on. Near-white, near-black and grey are dropped: they are
 * background and ink, not brand.
 */
export const extractDominantColours = (src: string): Promise<string[]> =>
  new Promise((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = "anonymous"
    image.onload = () => {
      const size = 48
      const canvas = document.createElement("canvas")
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext("2d")
      if (!ctx) return reject(new Error("no 2d context"))
      ctx.drawImage(image, 0, 0, size, size)

      const { data } = ctx.getImageData(0, 0, size, size)
      const buckets = new Map<string, { count: number; r: number; g: number; b: number; sat: number }>()

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i]
        const g = data[i + 1]
        const b = data[i + 2]
        const a = data[i + 3]
        if (a < 128) continue

        const max = Math.max(r, g, b)
        const min = Math.min(r, g, b)
        const sat = max === 0 ? 0 : (max - min) / max
        // Drop paper, ink and grey: no brand lives there.
        if (max > 240 && min > 220) continue
        if (max < 28) continue
        if (sat < 0.18) continue

        const key = `${r >> 5}-${g >> 5}-${b >> 5}`
        const bucket = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0, sat: 0 }
        bucket.count += 1
        bucket.r += r
        bucket.g += g
        bucket.b += b
        bucket.sat += sat
        buckets.set(key, bucket)
      }

      const ranked = [...buckets.values()]
        .map((bucket) => ({
          weight: bucket.count * (0.4 + (bucket.sat / bucket.count) * 0.6),
          r: Math.round(bucket.r / bucket.count),
          g: Math.round(bucket.g / bucket.count),
          b: Math.round(bucket.b / bucket.count),
        }))
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 3)
        .map(({ r, g, b }) =>
          "#" + [r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")
        )

      resolve(ranked)
    }
    image.onerror = () => reject(new Error("image load failed"))
    image.src = src
  })

/**
 * Turn the ranked colours into primary/accent pairs the pickers can offer, the
 * same rotation the wizard's step 4 uses: each colour leads once, partnered with
 * the next one round.
 */
export const pairsFromColours = (colours: string[]): ColourPair[] => {
  if (colours.length === 0) return []
  return colours.map((primary, i) => ({
    primary,
    accent: colours[(i + 1) % colours.length] ?? primary,
  }))
}
