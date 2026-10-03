export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="flex-1">
      <div className="mx-auto w-full max-w-prose px-4 py-16 sm:px-6 sm:py-20">
        {children}
      </div>
    </main>
  )
}
