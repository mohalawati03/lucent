import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { ArrowLeftIcon } from "lucide-react"

import { DeleteRequest } from "@/components/property/maintenance/delete-request"
import { ManageRequest } from "@/components/property/maintenance/manage-request"
import { PostExpense } from "@/components/property/maintenance/post-expense"
import { MaintenancePriorityBadge } from "@/components/property/maintenance/priority-badge"
import { MaintenanceStatusBadge } from "@/components/property/maintenance/status-badge"
import { findLinkedExpense } from "@/components/property/maintenance/actions"
import type {
  MaintenanceBillableTo,
  MaintenancePriority,
  MaintenanceStatus,
} from "@/components/property/maintenance/schema"
import { FieldList, type Field } from "@/components/property/field-list"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { baisaToOmrInput, displayName, formatDate, formatMoney } from "@/lib/format"
import { signMaintenancePhotos } from "@/lib/storage/maintenance-photos"
import { createServerSupabase } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }

type Base = {
  id: string
  unit_id: string
  tenant_id: string | null
  title: string
  description: string | null
  category: string | null
  priority: MaintenancePriority
  status: MaintenanceStatus
  photo_urls: string[] | null
  created_at: string
  assigned_at: string | null
  resolved_at: string | null
  closed_at: string | null
  units: {
    unit_number: string
    building_id: string
    buildings: { id: string; name_en: string; name_ar: string | null } | null
  } | null
  tenants: { id: string; name_en: string; name_ar: string | null; phone: string | null } | null
}

type Internal = {
  vendor_name: string | null
  vendor_phone: string | null
  cost_baisa: number | string | null
  billable_to: MaintenanceBillableTo
  assigned_to: string | null
  resolution_note: string | null
}

const loadBase = async (id: string) => {
  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("maintenance_requests")
    .select(
      "id, unit_id, tenant_id, title, description, category, priority, status, photo_urls, created_at, assigned_at, resolved_at, closed_at, units(unit_number, building_id, buildings(id, name_en, name_ar)), tenants(id, name_en, name_ar, phone)"
    )
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  return { supabase, base: (data as unknown as Base | null) ?? null }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params
  const { base } = await loadBase(id)
  return base ? { title: base.title } : {}
}

export default async function MaintenanceDetailPage({ params }: Params) {
  const { id } = await params
  const user = await requireProductRole("property", "staff")
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  const t = await getTranslations("property.maintenance")

  const { supabase, base } = await loadBase(id)
  if (!base) notFound()

  const isManager = hasProductRole(user, "property", "manager")
  const canWrite = !org?.isReadOnly
  const readOnly = !canWrite

  const [internalRes, usersRes] = await Promise.all([
    supabase
      .from("maintenance_requests_internal")
      .select("vendor_name, vendor_phone, cost_baisa, billable_to, assigned_to, resolution_note")
      .eq("id", id)
      .maybeSingle(),
    // Assignable internal owners for the request. Active users only; a portal
    // user has no row here (§2).
    supabase
      .from("users")
      .select("id, name, is_active")
      .eq("is_active", true)
      .order("name", { ascending: true }),
  ])

  const internal = (internalRes.data as Internal | null) ?? {
    vendor_name: null,
    vendor_phone: null,
    cost_baisa: 0,
    billable_to: "owner" as MaintenanceBillableTo,
    assigned_to: null,
    resolution_note: null,
  }

  const staff = (usersRes.data ?? []).map((u) => ({
    id: u.id as string,
    name: (u.name as string | null) || (u.id as string),
  }))
  const staffName = new Map(staff.map((s) => [s.id, s.name]))

  const costBaisa = Number(internal.cost_baisa ?? 0)

  // Sign the tenant's photos into short-lived URLs (§15). A key this office may
  // not read simply does not appear.
  const photoKeys = base.photo_urls ?? []
  const signed = await signMaintenancePhotos(photoKeys)
  const photoUrls = photoKeys
    .map((key) => signed.get(key))
    .filter((url): url is string => Boolean(url))

  const building = base.units?.buildings ?? null
  const buildingLabel = building
    ? displayName(building.name_en, building.name_ar, locale)
    : null
  const tenantLabel = base.tenants
    ? displayName(base.tenants.name_en, base.tenants.name_ar, locale)
    : null

  // The linked owner-expense, if it has been posted (manager-only lookup).
  const linkedExpenseId =
    isManager && building ? await findLinkedExpense(id, building.id) : null
  const canPostExpense =
    isManager &&
    canWrite &&
    internal.billable_to === "owner" &&
    costBaisa > 0 &&
    (base.status === "resolved" || base.status === "closed") &&
    !linkedExpenseId

  const facts: Field[] = [
    {
      label: t("columns.unit"),
      value: (
        <Link
          href={`/units/${base.unit_id}`}
          className="text-brand-ink hover:underline"
        >
          <span className="numeric">{base.units?.unit_number ?? "–"}</span>
          {buildingLabel ? ` · ${buildingLabel}` : ""}
        </Link>
      ),
    },
    {
      label: t("columns.tenant"),
      value: tenantLabel ?? t("noTenant"),
      muted: !tenantLabel,
    },
    { label: t("columns.category"), value: base.category || t("noCategory"), muted: !base.category },
    { label: t("columns.created"), value: formatDate(base.created_at, locale), numeric: true },
  ]

  const workflowFacts: Field[] = [
    {
      label: t("manage.vendorName"),
      value: internal.vendor_name || t("unassigned"),
      muted: !internal.vendor_name,
    },
    {
      label: t("manage.vendorPhone"),
      value: internal.vendor_phone || "–",
      numeric: true,
      ltr: true,
      muted: !internal.vendor_phone,
    },
    {
      label: t("manage.assignedTo"),
      value: internal.assigned_to ? staffName.get(internal.assigned_to) ?? "–" : t("unassigned"),
      muted: !internal.assigned_to,
    },
    { label: t("manage.cost"), value: formatMoney(costBaisa, locale), numeric: true },
    { label: t("manage.billableTo"), value: t(`billable.${internal.billable_to}`) },
    { label: t("assignedAt"), value: formatDate(base.assigned_at, locale), numeric: true },
    { label: t("resolvedAt"), value: formatDate(base.resolved_at, locale), numeric: true },
    { label: t("closedAt"), value: formatDate(base.closed_at, locale), numeric: true },
  ]

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
      <div>
        <header className="flex flex-wrap items-start justify-between gap-3 pb-4">
          <h1 className="heading flex flex-wrap items-center gap-3 text-xl">
            {base.title}
            <MaintenanceStatusBadge status={base.status} label={t(`status.${base.status}`)} />
            <MaintenancePriorityBadge
              priority={base.priority}
              label={t(`priority.${base.priority}`)}
            />
          </h1>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/maintenance">
                <ArrowLeftIcon className="rtl:-scale-x-100" aria-hidden />
                {t("back")}
              </Link>
            </Button>
            {isManager && canWrite && (
              <DeleteRequest id={id} redirectTo="/maintenance" />
            )}
          </div>
        </header>

        <FieldList fields={facts} />

        {base.description && (
          <div className="pt-5">
            <h2 className="label-caps pb-1 text-muted-foreground">{t("descriptionTitle")}</h2>
            <p className="whitespace-pre-wrap text-sm">{base.description}</p>
          </div>
        )}
      </div>

      {photoUrls.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="heading text-base">{t("photosTitle")}</h2>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {photoUrls.map((url, i) => (
              <li
                key={url}
                className="aspect-square overflow-hidden rounded-md border border-border bg-muted"
              >
                {/* Short-lived signed URL to a private object; a plain img keeps
                    next/image out of a remote-host allowlist for an expiring URL. */}
                <a href={url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt={t("photoAlt", { n: i + 1 })}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("workflowTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <FieldList fields={workflowFacts} />
            {internal.resolution_note && (
              <div>
                <h3 className="label-caps pb-1 text-muted-foreground">
                  {t("manage.resolutionNote")}
                </h3>
                <p className="whitespace-pre-wrap text-sm">{internal.resolution_note}</p>
              </div>
            )}

            {/* Billable flow (§8.8): a cost billed to the owner becomes a building
                expense so it reaches the owner statement share-adjusted. Manager
                step; staff see the pending hint instead. */}
            {internal.billable_to === "owner" && costBaisa > 0 && (
              <div className="flex flex-col gap-2 rounded-md border border-border bg-muted/40 p-3">
                <p className="text-sm text-muted-foreground">{t("expense.explain")}</p>
                {linkedExpenseId ? (
                  <Link
                    href={`/expenses/${linkedExpenseId}`}
                    className="text-sm text-brand-ink hover:underline"
                  >
                    {t("expense.view")}
                  </Link>
                ) : canPostExpense ? (
                  <PostExpense id={id} />
                ) : !isManager ? (
                  <p className="text-xs text-muted-foreground">{t("expense.managerOnly")}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">{t("expense.resolveFirst")}</p>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("manage.title")}</CardTitle>
          </CardHeader>
          <CardContent>
            {readOnly ? (
              <p className="text-sm text-muted-foreground">{t("manage.readOnly")}</p>
            ) : (
              <ManageRequest
                id={id}
                readOnly={readOnly}
                staff={staff}
                defaults={{
                  status: base.status,
                  vendor_name: internal.vendor_name ?? "",
                  vendor_phone: internal.vendor_phone ?? "",
                  assigned_to: internal.assigned_to ?? "",
                  billable_to: internal.billable_to,
                  cost_omr: costBaisa > 0 ? baisaToOmrInput(costBaisa) : "",
                  resolution_note: internal.resolution_note ?? "",
                }}
              />
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  )
}
