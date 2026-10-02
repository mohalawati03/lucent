import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ExternalLinkIcon, PencilIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import {
  deleteTenant,
  restoreTenant,
} from "@/app/(workspace)/(staff)/tenants/actions"
import { DeleteWithUndo } from "@/components/property/delete-with-undo"
import { DocumentsCard } from "@/components/property/documents/documents-card"
import { OfficeInvite } from "@/components/portal/tenant/invite/office-invite"
import { FieldList, type Field } from "@/components/property/field-list"
import { TenancyBadge, type TenancyState } from "@/components/property/tenants/tenancy-badge"
import {
  RecordCard,
  RecordCardHeader,
  RecordPage,
  RecordPanel,
  RecordTabs,
  type RecordFact,
  type RecordStat,
  type RecordTab,
} from "@/components/shared/record-page"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { displayName, formatDate, formatMoney } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }
type PageProps = Params & { searchParams: Promise<{ tab?: string }> }

type TenantRow = {
  id: string
  name_en: string
  name_ar: string | null
  phone: string | null
  email: string | null
  nationality: string | null
  employer: string | null
  employer_phone: string | null
  emergency_contact_name: string | null
  emergency_contact_phone: string | null
  cr_number: string | null
  cr_expiry_date: string | null
  portal_user_id: string | null
}

type PortalInviteRow = {
  id: string
  email: string
  expires_at: string
}

type ContractRow = {
  id: string
  contract_number: string | null
  rent_baisa: string | number
  start_date: string
  end_date: string
  deposit_baisa: string | number
  status: string
  units: {
    id: string
    unit_number: string
    buildings: { id: string; name_en: string; name_ar: string | null } | null
  } | null
}

type DocumentRow = {
  id: string
  entity_type: string
  file_name: string
  file_size: number | null
  mime_type: string | null
  category: string
  uploaded_at: string
  visible_to_tenant: boolean
  visible_to_owner: boolean
  uploader: { name: string | null; avatar_url: string | null } | null
}

/** `portal` exists for a manager only, exactly as the invitation panel did. */
const ALL_TABS = ["overview", "portal", "documents"] as const
type Tab = (typeof ALL_TABS)[number]

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params
  const locale = await resolveLocale()
  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("tenants")
    .select("name_en, name_ar")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  if (!data) return {}
  return { title: displayName(data.name_en, data.name_ar, locale) }
}

export default async function TenantDetail({ params, searchParams }: PageProps) {
  const { id } = await params
  const { tab: tabParam } = await searchParams
  const user = await requireProductRole("property", "staff")
  const [t, tProp, locale, org] = await Promise.all([
    getTranslations("property.tenants.detail"),
    getTranslations("property"),
    resolveLocale(),
    getOrgContext(),
  ])
  const canSeePii = hasProductRole(user, "property", "manager")
  const canWrite = !org?.isReadOnly

  const supabase = await createServerSupabase()

  const [tenantResult, sensitiveResult, internalResult, contractResult, docsResult, inviteResult] =
    await Promise.all([
      supabase
        .from("tenants")
        .select(
          "id, name_en, name_ar, phone, email, nationality, employer, employer_phone, emergency_contact_name, emergency_contact_phone, cr_number, cr_expiry_date, portal_user_id"
        )
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle(),
      supabase
        .from("tenants_sensitive")
        .select("civil_id, passport_number")
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("tenants_internal")
        .select("notes")
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("contracts")
        .select(
          "id, contract_number, rent_baisa, start_date, end_date, deposit_baisa, status, units(id, unit_number, buildings(id, name_en, name_ar))"
        )
        .eq("tenant_id", id)
        .in("status", ["active", "expiring"])
        .is("deleted_at", null)
        .order("start_date", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("documents")
        .select(
          "id, entity_type, file_name, file_size, mime_type, category, uploaded_at, visible_to_tenant, visible_to_owner, uploader:uploaded_by(name, avatar_url)"
        )
        .eq("entity_type", "tenant")
        .eq("entity_id", id)
        .is("deleted_at", null)
        .order("uploaded_at", { ascending: false }),
      // The outstanding portal invitation for this tenant, if any.
      // invitations_manager_select admits a tenant_portal row to a property
      // manager; a non-manager reads nothing here and the panel is not rendered.
      supabase
        .from("invitations")
        .select("id, email, expires_at")
        .eq("linked_entity_id", id)
        .eq("role", "tenant_portal")
        .is("accepted_at", null)
        .is("revoked_at", null)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ])

  const tenant = tenantResult.data as TenantRow | null
  if (!tenant) notFound()

  const sensitive = sensitiveResult.data as {
    civil_id: string | null
    passport_number: string | null
  } | null
  const notes = (internalResult.data as { notes: string | null } | null)?.notes
  const contract = contractResult.data as unknown as ContractRow | null
  const documents = (docsResult.data ?? []) as unknown as DocumentRow[]
  const pendingInvite = inviteResult.data as PortalInviteRow | null

  const piiValue = (value: string | null | undefined): Field["value"] =>
    canSeePii ? value || tProp("notSet") : tProp("piiHidden")

  const identityFields: Field[] = [
    { label: t("nameAr"), value: tenant.name_ar || tProp("notSet"), muted: !tenant.name_ar },
    { label: t("civilId"), value: piiValue(sensitive?.civil_id), numeric: canSeePii, muted: !canSeePii },
    { label: t("passport"), value: piiValue(sensitive?.passport_number), numeric: canSeePii, muted: !canSeePii },
    { label: t("nationality"), value: tenant.nationality || tProp("notSet"), muted: !tenant.nationality },
  ]

  const contactFields: Field[] = [
    { label: t("phone"), value: tenant.phone || tProp("notSet"), numeric: !!tenant.phone, ltr: !!tenant.phone, muted: !tenant.phone },
    { label: t("email"), value: tenant.email || tProp("notSet"), muted: !tenant.email },
  ]

  const employmentFields: Field[] = [
    { label: t("employer"), value: tenant.employer || tProp("notSet"), muted: !tenant.employer },
    { label: t("employerPhone"), value: tenant.employer_phone || tProp("notSet"), numeric: !!tenant.employer_phone, ltr: !!tenant.employer_phone, muted: !tenant.employer_phone },
  ]

  // A company tenant's CR (0056), beside the employer it stands in for.
  if (tenant.cr_number || tenant.cr_expiry_date) {
    employmentFields.push(
      { label: t("crNumber"), value: tenant.cr_number || tProp("notSet"), numeric: !!tenant.cr_number, ltr: !!tenant.cr_number, muted: !tenant.cr_number },
      {
        label: t("crExpiry"),
        value: tenant.cr_expiry_date ? formatDate(tenant.cr_expiry_date, locale) : tProp("notSet"),
        numeric: !!tenant.cr_expiry_date,
        muted: !tenant.cr_expiry_date,
      }
    )
  }

  const emergencyFields: Field[] = [
    { label: t("emergencyName"), value: tenant.emergency_contact_name || tProp("notSet"), muted: !tenant.emergency_contact_name },
    { label: t("emergencyPhone"), value: tenant.emergency_contact_phone || tProp("notSet"), numeric: !!tenant.emergency_contact_phone, ltr: !!tenant.emergency_contact_phone, muted: !tenant.emergency_contact_phone },
  ]

  const unit = contract?.units ?? null
  const building = unit?.buildings ?? null

  // The live-contract read already tells the page where this person lives, so
  // the header's state costs nothing extra (see tenancy-badge.tsx).
  const tenancy: TenancyState = !contract
    ? "none"
    : contract.status === "expiring"
      ? "expiring"
      : "housed"
  const tenancyLabel =
    tenancy === "none"
      ? tProp("tenants.notHoused")
      : tProp(`tenants.tenancy.${tenancy}`)

  const tabKeys = ALL_TABS.filter((key) => key !== "portal" || canSeePii)
  const tab: Tab = (tabKeys as readonly string[]).includes(tabParam ?? "")
    ? (tabParam as Tab)
    : "overview"
  const tabHref = (key: Tab) => (key === "overview" ? `/tenants/${id}` : `/tenants/${id}?tab=${key}`)
  const tabs: RecordTab[] = tabKeys.map((key) => ({
    key,
    label: t(`tabs.${key}`),
    href: tabHref(key),
    current: tab === key,
    count: key === "documents" ? documents.length : undefined,
  }))

  const facts: RecordFact[] = [
    {
      label: t("unit"),
      value: unit ? (
        <Link href={`/units/${unit.id}`} className="text-brand-ink hover:underline">
          {unit.unit_number}
        </Link>
      ) : (
        "–"
      ),
    },
    {
      label: t("building"),
      value: building ? (
        <Link href={`/buildings/${building.id}`} className="text-brand-ink hover:underline">
          {displayName(building.name_en, building.name_ar, locale)}
        </Link>
      ) : (
        "–"
      ),
    },
    {
      label: t("phone"),
      value: tenant.phone ? <bdi dir="ltr">{tenant.phone}</bdi> : "–",
    },
    { label: t("email"), value: tenant.email || "–" },
    { label: t("nationality"), value: tenant.nationality || "–" },
    { label: t("starts"), value: contract ? formatDate(contract.start_date, locale) : "–" },
  ]

  // Only rendered for a housed tenant: three empty figures on a person with no
  // tenancy would say nothing (§6, an absence is not a state to dress up).
  const stats: RecordStat[] | undefined = contract
    ? [
        { label: t("rent"), value: formatMoney(contract.rent_baisa, locale) },
        { label: t("deposit"), value: formatMoney(contract.deposit_baisa, locale) },
        { label: t("ends"), value: formatDate(contract.end_date, locale) },
      ]
    : undefined

  return (
    <RecordPage
      back={{ href: "/tenants", label: tProp("tenants.backToList") }}
      title={displayName(tenant.name_en, tenant.name_ar, locale)}
      status={<TenancyBadge state={tenancy} label={tenancyLabel} />}
      facts={facts}
      stats={stats}
      tabs={<RecordTabs label={tProp("tenants.sections")} tabs={tabs} />}
      actions={
        canWrite ? (
          <Button asChild variant="outline">
            <Link href={`/tenants/${tenant.id}/edit`}>
              <PencilIcon aria-hidden />
              {t("edit")}
            </Link>
          </Button>
        ) : undefined
      }
      menu={
        canWrite && canSeePii ? (
          <>
            <DeleteWithUndo
              id={tenant.id}
              remove={deleteTenant}
              restore={restoreTenant}
              redirectTo="/tenants"
              asMenuItem
              labels={{
                delete: t("delete"),
                deleted: tProp("tenants.toast.deleted"),
                restored: tProp("tenants.toast.restored"),
                undo: tProp("tenants.toast.undo"),
                failed: tProp("tenants.form.errors.server"),
              }}
            />
          </>
        ) : undefined
      }
    >
      {/* ── OVERVIEW ─────────────────────────────────────────────────────── */}
      <RecordPanel active={tab === "overview"}>
        <RecordCard as="section">
          <RecordCardHeader
            title={t("tenancy")}
            action={
              unit ? (
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/units/${unit.id}`}>
                    <ExternalLinkIcon aria-hidden />
                    {t("openUnit")}
                  </Link>
                </Button>
              ) : undefined
            }
          />
          {contract && unit ? (
            <FieldList
              fields={[
                { label: t("unit"), value: unit.unit_number, numeric: true },
                {
                  label: t("building"),
                  value: building
                    ? displayName(building.name_en, building.name_ar, locale)
                    : "–",
                },
                { label: t("rent"), value: formatMoney(contract.rent_baisa, locale), numeric: true },
                {
                  label: t("status"),
                  value: (
                    <Badge variant="outline">{tProp(`contractStatus.${contract.status}`)}</Badge>
                  ),
                },
                { label: t("starts"), value: formatDate(contract.start_date, locale), numeric: true },
                { label: t("ends"), value: formatDate(contract.end_date, locale), numeric: true },
                { label: t("deposit"), value: formatMoney(contract.deposit_baisa, locale), numeric: true },
              ]}
            />
          ) : (
            <p className="text-sm text-muted-foreground">{t("noTenancy")}</p>
          )}
        </RecordCard>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <RecordCard as="section">
            <RecordCardHeader title={t("identity")} />
            <FieldList fields={identityFields} className="sm:grid-cols-1" />
          </RecordCard>

          <RecordCard as="section">
            <RecordCardHeader title={t("contact")} />
            <FieldList fields={contactFields} className="sm:grid-cols-1" />
          </RecordCard>

          <RecordCard as="section">
            <RecordCardHeader title={t("employment")} />
            <FieldList fields={employmentFields} className="sm:grid-cols-1" />
          </RecordCard>

          <RecordCard as="section">
            <RecordCardHeader title={t("emergency")} />
            <FieldList fields={emergencyFields} className="sm:grid-cols-1" />
          </RecordCard>
        </div>

        {notes && (
          <RecordCard as="section">
            <RecordCardHeader title={tProp("tenants.form.notes")} />
            <p className="max-w-prose text-sm whitespace-pre-wrap">{notes}</p>
          </RecordCard>
        )}
      </RecordPanel>

      {/* ── PORTAL ── manager only, exactly as the panel always was. */}
      {canSeePii && (
        <RecordPanel active={tab === "portal"}>
          <OfficeInvite
            tenantId={tenant.id}
            canWrite={canWrite}
            hasEmail={!!tenant.email}
            portalActive={!!tenant.portal_user_id}
            pending={
              pendingInvite
                ? {
                    id: pendingInvite.id,
                    email: pendingInvite.email,
                    expiresLabel: formatDate(pendingInvite.expires_at, locale),
                  }
                : null
            }
          />
        </RecordPanel>
      )}

      {/* ── DOCUMENTS ── upload, download (signed-URL hop, §15), and the
          manager-only share and delete controls, mirroring 0006's policies. */}
      <RecordPanel active={tab === "documents"}>
        <DocumentsCard
          entityType="tenant"
          entityId={tenant.id}
          documents={documents.map((doc) => ({
            id: doc.id,
            entityType: doc.entity_type,
            fileName: doc.file_name,
            fileSize: doc.file_size,
            mimeType: doc.mime_type,
            category: doc.category,
            uploadedAtLabel: formatDate(doc.uploaded_at, locale),
            uploader: doc.uploader?.name ?? null,
            uploaderAvatarUrl: doc.uploader?.avatar_url ?? null,
            visibleToTenant: doc.visible_to_tenant,
            visibleToOwner: doc.visible_to_owner,
          }))}
          canUpload={canWrite}
          canManage={canWrite && canSeePii}
        />
      </RecordPanel>
    </RecordPage>
  )
}
