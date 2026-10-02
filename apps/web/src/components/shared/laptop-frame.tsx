import Image from "next/image"

import { cn } from "@/lib/utils"

/**
 * A real capture of the product, on a laptop (the Oct 2026 spec: "the
 * dashboard, in Arabic, on a laptop" — never a stock photo). The screen is a
 * charcoal bezel around a 16:10 capture; the base is a touch wider than the
 * screen, with the finger notch, so it reads as a laptop at any size. Every
 * measure is relative, so the frame scales from a phone to a wide desktop
 * without a breakpoint.
 */
export function LaptopFrame({
  src,
  alt,
  caption,
  priority = false,
  className,
}: {
  src: string
  alt: string
  caption?: string
  priority?: boolean
  className?: string
}) {
  return (
    <figure className={cn("relative mx-auto w-full max-w-5xl", className)}>
      <div className="rounded-[clamp(0.7rem,1.6vw,1.4rem)] bg-[#161b21] p-[1.1%] pb-[1.5%] shadow-[0_44px_90px_-46px_rgb(15_23_42/0.6)] ring-1 ring-black/10 dark:ring-white/10">
        <div className="relative aspect-[16/10] overflow-hidden rounded-[clamp(0.3rem,0.8vw,0.6rem)] bg-[#f5f1ea]">
          <Image
            src={src}
            alt={alt}
            fill
            priority={priority}
            sizes="(min-width: 1100px) 64rem, 96vw"
            className="object-cover object-top"
          />
        </div>
      </div>
      <div
        aria-hidden="true"
        className="relative -mx-[6%] h-[clamp(0.55rem,1.4vw,1.05rem)] rounded-b-[clamp(0.6rem,1.6vw,1.4rem)] bg-gradient-to-b from-[#dfe3e7] to-[#9ea7b1] dark:from-[#3a4552] dark:to-[#1d2530]"
      >
        <span className="absolute inset-x-[43%] top-0 h-[38%] rounded-b-md bg-black/15" />
      </div>
      {caption ? (
        <figcaption className="text-muted-foreground mt-5 text-center text-sm">{caption}</figcaption>
      ) : null}
    </figure>
  )
}
