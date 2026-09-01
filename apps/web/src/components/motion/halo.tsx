import { cn } from "@/lib/utils"

/**
 * The light behind the LucentMark: a conic ice gradient, radially masked and
 * heavily blurred, rotating imperceptibly. Rotation of a radially symmetric
 * blur is direction-neutral — no rtl handling needed. Pure CSS, no JS cost.
 */
export function Halo({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 m-auto size-[26rem] rounded-full",
        "bg-[conic-gradient(from_0deg,var(--glow-1),var(--glow-2),var(--glow-3),var(--glow-1))]",
        "blur-3xl [mask-image:radial-gradient(closest-side,black,transparent)]",
        "animate-halo-spin",
        className
      )}
    />
  )
}
