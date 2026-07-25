import {
  Baby,
  BedDouble,
  Building2,
  Dumbbell,
  GraduationCap,
  HeartPulse,
  ShoppingCart,
  Stethoscope,
  type LucideIcon,
} from "lucide-react"
import { getTranslations, setRequestLocale } from "next-intl/server"

import { LucentMark } from "@/components/brand/logo"
import { FadeIn } from "@/components/fade-in"
import { SiteHeader } from "@/components/site-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

const products: {
  key: string
  icon: LucideIcon
  status: "inDevelopment" | "planned"
}[] = [
  { key: "school", icon: GraduationCap, status: "inDevelopment" },
  { key: "daycare", icon: Baby, status: "planned" },
  { key: "gym", icon: Dumbbell, status: "planned" },
  { key: "hotel", icon: BedDouble, status: "planned" },
  { key: "dental", icon: Stethoscope, status: "planned" },
  { key: "therapy", icon: HeartPulse, status: "planned" },
  { key: "retail", icon: ShoppingCart, status: "planned" },
  { key: "property", icon: Building2, status: "planned" },
]

export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const t = await getTranslations()

  return (
    <div className="flex min-h-svh flex-col">
      <SiteHeader />

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="from-secondary/70 pointer-events-none absolute inset-0 bg-gradient-to-b via-transparent to-transparent"
          />
          <div className="relative mx-auto flex w-full max-w-4xl flex-col items-center px-4 py-24 text-center sm:px-6 sm:py-32">
            <FadeIn>
              <LucentMark className="text-primary dark:text-foreground mx-auto size-14" />
            </FadeIn>
            <FadeIn delay={0.1}>
              <Badge variant="secondary" className="mt-8 font-normal">
                {t("hero.announcement")}
              </Badge>
            </FadeIn>
            <FadeIn delay={0.2}>
              <h1 className="font-heading mt-6 text-balance text-3xl font-light leading-relaxed tracking-[0.08em] sm:text-4xl md:text-5xl">
                {t("site.tagline")}
              </h1>
            </FadeIn>
            <FadeIn delay={0.3}>
              <p className="text-muted-foreground mt-8 max-w-2xl text-balance leading-relaxed">
                {t("hero.subtitle")}
              </p>
            </FadeIn>
            <FadeIn delay={0.4}>
              <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
                <Button size="lg">{t("hero.primaryCta")}</Button>
                <Button size="lg" variant="outline" asChild>
                  <a href="#solutions">{t("hero.secondaryCta")}</a>
                </Button>
              </div>
            </FadeIn>
          </div>
        </section>

        {/* Products */}
        <section id="solutions" className="border-border/60 border-t">
          <div className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6 sm:py-24">
            <FadeIn>
              <h2 className="font-heading text-center text-2xl font-light tracking-[0.06em] sm:text-3xl">
                {t("products.heading")}
              </h2>
              <p className="text-muted-foreground mx-auto mt-4 max-w-2xl text-balance text-center leading-relaxed">
                {t("products.sub")}
              </p>
            </FadeIn>
            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {products.map(({ key, icon: Icon, status }, index) => (
                <FadeIn key={key} delay={0.05 * index}>
                  <Card className="h-full transition-shadow hover:shadow-md">
                    <CardHeader>
                      <div className="flex items-center justify-between">
                        <div className="bg-secondary text-secondary-foreground flex size-10 items-center justify-center rounded-lg">
                          <Icon className="size-5" />
                        </div>
                        <Badge
                          variant={
                            status === "inDevelopment" ? "default" : "outline"
                          }
                          className="font-normal"
                        >
                          {t(`products.status.${status}`)}
                        </Badge>
                      </div>
                      <CardTitle className="mt-4 text-base">
                        {t(`products.${key}.name`)}
                      </CardTitle>
                      <CardDescription className="leading-relaxed">
                        {t(`products.${key}.blurb`)}
                      </CardDescription>
                    </CardHeader>
                  </Card>
                </FadeIn>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-border/60 border-t">
        <div className="text-muted-foreground mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-sm sm:flex-row sm:px-6">
          <div className="flex items-center gap-2">
            <LucentMark className="size-4" />
            <span>{t("footer.rights", { year: new Date().getFullYear() })}</span>
          </div>
          <span className="font-heading tracking-[0.2em]">LUCENT</span>
        </div>
      </footer>
    </div>
  )
}
