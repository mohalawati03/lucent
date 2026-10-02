import { cn } from "@/lib/utils"

/**
 * A phone, drawn rather than photographed: a charcoal body, a light screen
 * and the camera island. The screen keeps the product's LIGHT theme in both
 * of the site's themes — it is a picture of the app, not part of the page.
 */
export function PhoneFrame({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("relative mx-auto w-[min(21rem,88vw)]", className)}>
      <div className="rounded-[2.75rem] bg-[#161b21] p-[0.55rem] shadow-[0_50px_90px_-45px_rgb(15_23_42/0.65)] ring-1 ring-black/10 dark:ring-white/15">
        <div className="relative overflow-hidden rounded-[2.25rem] bg-[#f5f1ea] text-[#1c2229]">
          <span
            aria-hidden="true"
            className="absolute top-2.5 left-1/2 z-10 h-[1.35rem] w-[5.4rem] -translate-x-1/2 rounded-full bg-[#161b21]"
          />
          {children}
        </div>
      </div>
    </div>
  )
}
