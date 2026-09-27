/** The partner auth screens' card: the sign-in card's dress, centred. */
export const PartnerCard = ({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) => (
  <div className="flex justify-center px-5 py-10 sm:py-16">
    <section
      className={`flex w-full ${wide ? "max-w-lg" : "max-w-100"} flex-col gap-6 rounded-card bg-card p-7 text-card-foreground max-sm:p-5`}
    >
      {children}
    </section>
  </div>
)
