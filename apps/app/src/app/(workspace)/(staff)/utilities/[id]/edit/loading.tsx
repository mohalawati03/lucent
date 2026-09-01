import { useTranslations } from "next-intl"

import { Skeleton } from "@/components/ui/skeleton"

/**
 * The edit-utility-bill form mid-load (note 54: every navigation shows a
 * skeleton shaped like ITS page — this segment had none, so the route fell
 * back to the workspace's group shell). The title is a known string; the
 * subtitle is the unit's number, which only the data can say, so that one
 * line pulses. Below, the same four-section silhouette as the create
 * skeleton, because it is the same form arriving with its fields filled.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

const FieldRow = ({ index }: { index: number }) => (
  <div className="flex flex-col gap-2">
    <Skeleton style={stagger(index)} className="h-4 w-24" />
    <Skeleton style={stagger(index)} className="h-8 w-full pointer-coarse:h-11" />
  </div>
)

export default function Loading() {
  const t = useTranslations("property.utilities")

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header className="flex flex-col gap-3 pb-4">
        <div className="min-w-0">
          <h1 className="heading break-words text-xl">{t("editTitle")}</h1>
          {/* the unit number the real header prints — data, so a bar */}
          <div className="flex h-5 items-center pt-1" aria-hidden>
            <Skeleton className="h-4 w-24" />
          </div>
        </div>
        <hr className="ledger-rule" />
      </header>

      <div className="flex flex-col gap-4" aria-hidden>
        {[0, 1, 2, 3].map((section) => (
          <div
            key={section}
            className="flex min-w-0 flex-col gap-4.5 rounded-card bg-card p-6 max-sm:p-5"
          >
            <div className="flex h-7 items-center">
              <Skeleton className="h-5 w-36" />
            </div>
            <div className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <FieldRow index={section} />
                <FieldRow index={section + 1} />
              </div>
              <FieldRow index={section + 2} />
            </div>
          </div>
        ))}

        {/* the sticky action bar, at FormActions' own dress so nothing
            shifts when the real bar lands */}
        <div className="sticky bottom-0 z-20 flex flex-col gap-3 rounded-card bg-card p-6 shadow-[inset_0_1px_0_var(--hairline)] max-sm:p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Skeleton className="h-11 w-24 rounded-pill" />
            <Skeleton className="h-11 w-28 rounded-pill" />
          </div>
        </div>
      </div>
    </div>
  )
}
