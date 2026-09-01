import { useTranslations } from "next-intl"

import { PageHeader } from "@/components/shared/page-header"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * The new-building form mid-load (note 68): the REAL PageHeader — title and
 * subtitle are known strings — then the form shell's own silhouette: four
 * section cards on the RecordCard plane (identity, address, registration,
 * internal), each a title row over field rows at the h-8 control height that
 * rises to 44px under a coarse pointer, and the sticky action bar with its two
 * pills at the inline end. Sync; aria-hidden on the pulsing parts; breathing
 * pulse under the global reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

const FieldRow = ({ index }: { index: number }) => (
  <div className="flex flex-col gap-2">
    <Skeleton style={stagger(index)} className="h-4 w-24" />
    <Skeleton style={stagger(index)} className="h-8 w-full pointer-coarse:h-11" />
  </div>
)

export default function Loading() {
  const t = useTranslations("property.buildings")

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("addTitle")} description={t("addSubtitle")} />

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
              {/* a bilingual/paired row, then a full-width row — the form
                  shell's one-column rule with its single FieldPair exception */}
              <div className="grid gap-4 sm:grid-cols-2">
                <FieldRow index={section} />
                <FieldRow index={section + 1} />
              </div>
              <FieldRow index={section + 2} />
            </div>
          </div>
        ))}

        {/* the sticky action bar: quiet action first, commit last, inline end */}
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
