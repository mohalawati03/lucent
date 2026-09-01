import {
  PageHeaderSkeleton,
  SettingsCardsSkeleton,
  SettingsTabsSkeleton,
} from "@/components/shared/route-skeletons"

/**
 * My profile mid-load (notes 54/68) — the page's own column: header, the
 * settings tab strip, then the form cards. The profile page lives OUTSIDE the
 * /settings layout (note 71: it is staff-reachable while the settings shell is
 * manager-gated), so unlike the settings tabs it must draw the header and the
 * strip itself — without this file it fell through to the workspace root's
 * fallback and a dashboard flashed where a form was about to be.
 *
 * The strip is drawn for everyone even though SettingsTabStrip renders nothing
 * for a plain staff member: a skeleton cannot know the role without awaiting
 * (see the sync note in tenants/loading.tsx), and drawing the manager's shape
 * is the same trade the contracts skeleton makes.
 */
export default function Loading() {
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeaderSkeleton withDescription withAction={false} />
      <SettingsTabsSkeleton />
      <SettingsCardsSkeleton />
    </div>
  )
}
