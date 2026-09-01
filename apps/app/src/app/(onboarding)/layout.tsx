/**
 * The wizard's own layout (§8.14): a minimal shell with no sidebar and no
 * navigation, nothing to click away to. The root layout already supplies
 * <html>, the fonts, the direction and the intl provider; this gives the wizard
 * the workspace's own ground and canvas, so the first five minutes of the
 * product are drawn in the same material as the twelve months after them.
 *
 * The Lucent signature is NOT here any more. It used to be a centred "powered
 * by" under a full-bleed white page; it now sits at the foot of the wizard's
 * own branded column, beneath the office's identity where §6 puts it — and the
 * wizard is a client component, so it carries the link itself.
 */
export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col bg-page sm:p-4 lg:p-6">
      <main className="flex min-w-0 flex-1 overflow-hidden rounded-canvas bg-canvas shadow-canvas max-sm:rounded-none max-sm:shadow-none">
        {children}
      </main>
    </div>
  )
}
