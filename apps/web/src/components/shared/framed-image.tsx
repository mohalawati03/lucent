import Image from "next/image"

import { cn } from "@/lib/utils"

/**
 * A real photograph in the site's standard frame: soft rounded corners and
 * an ice hairline border, and nothing underneath it.
 *
 * The frame used to close on a ledger rule, the hairline that sits under
 * section headings. On a photograph it read as a stray underline rather than
 * a shelf, and the founder asked for it off three separate images before it
 * became clear the rule was the problem and not its placement. The border
 * already ends the picture; a second line below it only repeats that.
 */
export function FramedImage({
  src,
  alt,
  width,
  height,
  sizes,
  priority = false,
  className,
}: {
  src: string
  alt: string
  width: number
  height: number
  sizes: string
  priority?: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        "border-ice-line/60 relative w-full overflow-hidden rounded-2xl border",
        className
      )}
    >
      <Image
          src={src}
          alt={alt}
          width={width}
          height={height}
          sizes={sizes}
          priority={priority}
          className="h-auto w-full object-cover"
      />
    </div>
  )
}
