import Image from "next/image"

/**
 * The one place a client's logo is rendered, so the sign-in screen and the
 * workspace shell cannot drift apart again, they had settled on two opposite
 * answers to the same problem, from the same stated reason.
 *
 * Every office uploads to its own Supabase storage path, so there is no fixed
 * remote host to allowlist for next/image. `unoptimized` skips the optimiser
 * and its hostname check entirely, serving the file as uploaded, which keeps
 * the sizing and lazy-loading next/image gives without a raw <img> and the
 * lint suppression that comes with one.
 *
 * The intrinsic size is the largest this ever renders; the caller's class sets
 * the real box and object-contain keeps whatever aspect the office uploaded.
 * `wide` is the horizontal lockup's intrinsic box (founder, note 48): a
 * landscape asset drawn at the expanded rail's head, so its largest render is
 * wider and shallower than the square mark's.
 */
export const OrgLogo = ({
  src,
  alt,
  className,
  wide = false,
}: {
  src: string
  alt: string
  className: string
  /** The horizontal lockup (note 48) rather than the square mark. */
  wide?: boolean
}) => (
  <Image
    src={src}
    alt={alt}
    width={wide ? 224 : 160}
    height={wide ? 64 : 48}
    className={className}
    unoptimized
  />
)
