import { InfoIcon } from "lucide-react"

/**
 * What a settings surface says in the live demo when it deals in something
 * real — a merchant account's keys, an authenticator on a phone — that a
 * throwaway copy has no business holding. A flat card, the settings pages'
 * own dress, so it reads as part of the page rather than an error.
 */
export const DemoNote = ({ title, body }: { title: string; body: string }) => (
  <section className="flex items-start gap-3 rounded-card bg-card p-5">
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-wash text-brand-ink"
    >
      <InfoIcon className="size-4" />
    </span>
    <div className="flex min-w-0 flex-col gap-1">
      <h2 className="heading text-base">{title}</h2>
      <p className="text-sm text-muted-foreground">{body}</p>
    </div>
  </section>
)
