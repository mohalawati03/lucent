"use server"

import { revalidatePath } from "next/cache"
import { cookies } from "next/headers"

import { locales } from "@/i18n/config"
import { requireProductRole } from "@/lib/auth"
import { getOrgContext, stampOrgRevision } from "@/lib/org"
import {
  LANGUAGE_COOKIE,
  preferenceCookieOptions,
} from "@/lib/preferences"
import { createServerSupabase } from "@/lib/supabase/server"
import {
  generateUnits,
  MAX_FLOORS,
  MAX_UNITS_PER_FLOOR,
  type NumberingStyle,
} from "@/lib/onboarding/units"
import type { OnboardingState } from "@/lib/onboarding/state"

/**
 * The wizard's writers (§8.14). Every one is owner-only: onboarding is a
 * new-owner first-run flow, editing branding and the org profile is the owner's
 * alone (§6), and inviting the team is manager-and-up but the wizard's operator
 * is always the owner, so a single guard covers the screen. A read-only
 * subscription (§11) refuses every write here as everywhere.
 *
 * §8.14's rule is "saved after every step, to the database": most steps write
 * their answer to its real home (organizations, buildings, units, invitations)
 * AND record where he is through `progress`, the slice of onboarding_state that
 * has no home of its own. The client passes the step pointer and the branching
 * answers in `progress`; the merge below keeps nested keys (skipped) rather than
 * clobbering them, which a bare jsonb `||` would not.
 */

export type ActionResult = {
  ok: boolean
  message?: "readOnly" | "server" | "invalid" | "forbidden"
}

type OwnerScope = {
  userId: string
  orgId: string
  supabase: Awaited<ReturnType<typeof createServerSupabase>>
}

const ownerScope = async (): Promise<
  { ok: true; scope: OwnerScope } | { ok: false; result: ActionResult }
> => {
  const user = await requireProductRole("property", "owner")
  const org = await getOrgContext()
  if (!org) return { ok: false, result: { ok: false, message: "forbidden" } }
  if (org.isReadOnly) return { ok: false, result: { ok: false, message: "readOnly" } }

  return {
    ok: true,
    scope: { userId: user.id, orgId: org.id, supabase: await createServerSupabase() },
  }
}

/** Merge a patch into onboarding_state, preserving the nested `skipped` map. */
const mergeState = async (
  scope: OwnerScope,
  patch: Partial<OnboardingState>
): Promise<boolean> => {
  const { data } = await scope.supabase
    .from("organizations")
    .select("onboarding_state")
    .eq("id", scope.orgId)
    .maybeSingle()

  const current = (data?.onboarding_state as OnboardingState | null) ?? {}
  const next: OnboardingState = {
    ...current,
    ...patch,
    skipped: { ...(current.skipped ?? {}), ...(patch.skipped ?? {}) },
  }

  const { error } = await scope.supabase
    .from("organizations")
    .update({ onboarding_state: next })
    .eq("id", scope.orgId)

  if (error) {
    console.error("[onboarding:mergeState]", error.message)
    return false
  }
  return true
}

/**
 * Record progress with no other side effect: the buildings-count and
 * who-owns-them screens, a Skip, a Back. This is the plain "saved after every
 * step" writer.
 */
export async function saveProgress(
  progress: Partial<OnboardingState>
): Promise<ActionResult> {
  const scoped = await ownerScope()
  if (!scoped.ok) return scoped.result
  const ok = await mergeState(scoped.scope, progress)
  revalidatePath("/onboarding")
  return ok ? { ok: true } : { ok: false, message: "server" }
}

/**
 * Step 0. Language is per-user (§5): the users row is the source of truth so it
 * follows him to another device, and the cookie mirrors it for the first paint.
 * No redirect (the wizard stays put and refreshes client-side), unlike the
 * preferences action this deliberately mirrors.
 */
export async function saveOnboardingLanguage(
  language: string,
  progress: Partial<OnboardingState>
): Promise<ActionResult> {
  const scoped = await ownerScope()
  if (!scoped.ok) return scoped.result
  if (!(locales as readonly string[]).includes(language)) {
    return { ok: false, message: "invalid" }
  }

  const { error } = await scoped.scope.supabase
    .from("users")
    .update({ language })
    .eq("id", scoped.scope.userId)
  if (error) console.error("[onboarding:language]", error.message)

  const jar = await cookies()
  jar.set(LANGUAGE_COOKIE, language, preferenceCookieOptions)

  await mergeState(scoped.scope, progress)
  // The document dir and every rendered string change; nothing cached survives.
  revalidatePath("/", "layout")
  return { ok: true }
}

/** Step 2. The office: names, phone, CR. The only multi-field screen. Blank is
 *  allowed everywhere (§8.14 no blocking validation); empty strings become null
 *  so a skipped field is the absence of a value, not "". */
export async function saveOffice(
  input: {
    name_en: string
    name_ar: string
    phone: string
    cr_number: string
  },
  progress: Partial<OnboardingState>
): Promise<ActionResult> {
  const scoped = await ownerScope()
  if (!scoped.ok) return scoped.result

  const clean = (value: string, max: number) => {
    const trimmed = value.trim().slice(0, max)
    return trimmed === "" ? null : trimmed
  }

  // name_en is NOT NULL on organizations; keep whatever is already there when he
  // leaves it blank rather than trying to write null.
  const patch: Record<string, string | null> = {
    name_ar: clean(input.name_ar, 200),
    phone: clean(input.phone, 40),
    cr_number: clean(input.cr_number, 40),
  }
  const nameEn = clean(input.name_en, 200)
  if (nameEn) patch.name_en = nameEn

  const { error } = await scoped.scope.supabase
    .from("organizations")
    .update(patch)
    .eq("id", scoped.scope.orgId)
  if (error) {
    console.error("[onboarding:office]", error.message)
    return { ok: false, message: "server" }
  }

  await mergeState(scoped.scope, progress)
  revalidatePath("/", "layout")
  return { ok: true }
}

/**
 * Step 3. The logo upload lands here as bytes and goes to the public org-logos
 * bucket, which the team/account-settings migration (0019_org_logo_storage)
 * owns and which this step deliberately shares: one bucket, one key per office
 * (${org_id}/logo), so a logo set here or in settings is the same object. The
 * write policy pins the org_id prefix to the caller and gates it to the owner.
 * The public URL is recorded on organizations.logo_url. Runs under the owner's
 * session, never the service role (§14 rule 9). PNG, JPEG and WebP only, the
 * bucket's own allow-list.
 */
export async function uploadLogo(formData: FormData): Promise<
  ActionResult & { url?: string }
> {
  const scoped = await ownerScope()
  if (!scoped.ok) return scoped.result

  const file = formData.get("logo")
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, message: "invalid" }
  }
  if (file.size > 2_097_152) return { ok: false, message: "invalid" }
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    return { ok: false, message: "invalid" }
  }

  const path = `${scoped.scope.orgId}/logo`
  const { error: uploadError } = await scoped.scope.supabase.storage
    .from("org-logos")
    .upload(path, file, { upsert: true, contentType: file.type })
  if (uploadError) {
    console.error("[onboarding:logo:upload]", uploadError.message)
    return { ok: false, message: "server" }
  }

  const {
    data: { publicUrl },
  } = scoped.scope.supabase.storage.from("org-logos").getPublicUrl(path)
  // A cache-buster so a replaced logo is not served stale from the CDN.
  const url = `${publicUrl}?v=${Date.now()}`

  const { error } = await scoped.scope.supabase
    .from("organizations")
    .update({ logo_url: url })
    .eq("id", scoped.scope.orgId)
  if (error) {
    console.error("[onboarding:logo:record]", error.message)
    return { ok: false, message: "server" }
  }

  revalidatePath("/", "layout")
  return { ok: true, url }
}

/**
 * Step 4, the signature step. The chosen colours persist to
 * organizations.primary_color / accent_color; the root layout turns them into
 * the --org-* custom properties on the next request, and contrast.ts derives
 * every readable tone. The morph itself is client-side (400ms); this only makes
 * it permanent. Colours are validated to the same #rrggbb the column's check
 * constraint enforces, so a bad value is refused here rather than at the
 * database.
 */
export async function saveBranding(
  input: { primary_color: string; accent_color: string },
  progress: Partial<OnboardingState>
): Promise<ActionResult> {
  const scoped = await ownerScope()
  if (!scoped.ok) return scoped.result

  const hex = /^#[0-9a-fA-F]{6}$/
  if (!hex.test(input.primary_color) || !hex.test(input.accent_color)) {
    return { ok: false, message: "invalid" }
  }

  const { error } = await scoped.scope.supabase
    .from("organizations")
    .update({
      primary_color: input.primary_color,
      accent_color: input.accent_color,
    })
    .eq("id", scoped.scope.orgId)
  if (error) {
    console.error("[onboarding:branding]", error.message)
    return { ok: false, message: "server" }
  }

  await mergeState(scoped.scope, progress)
  // The same invalidation the settings Branding tab needs, and for a sharper
  // reason: the wizard ends by walking the new owner into their workspace, and
  // that first screen must be wearing the colours they just chose rather than
  // the Lucent defaults for the next minute. See ORG_REVISION_COOKIE.
  await stampOrgRevision()
  revalidatePath("/", "layout")
  return { ok: true }
}

/** Step 7. The first building: a name and a dropped map pin (§8.14, location is
 *  a pin, never a typed address). Returns the id so step 8 adds units to it and
 *  a resume does not create a second building. */
export async function createFirstBuilding(
  input: {
    name_en: string
    name_ar: string
    latitude: number | null
    longitude: number | null
    governorate: string | null
  },
  progress: Partial<OnboardingState>
): Promise<ActionResult & { buildingId?: string }> {
  const scoped = await ownerScope()
  if (!scoped.ok) return scoped.result

  const name = input.name_en.trim().slice(0, 200)
  if (!name) return { ok: false, message: "invalid" }

  const inRange = (v: number | null, lo: number, hi: number) =>
    v == null ? null : v >= lo && v <= hi ? v : null

  const { data, error } = await scoped.scope.supabase
    .from("buildings")
    .insert({
      org_id: scoped.scope.orgId,
      name_en: name,
      name_ar: input.name_ar.trim().slice(0, 200) || null,
      governorate: input.governorate?.trim().slice(0, 120) || null,
      latitude: inRange(input.latitude, -90, 90),
      longitude: inRange(input.longitude, -180, 180),
    })
    .select("id")
    .single()
  if (error || !data) {
    console.error("[onboarding:building]", error?.message)
    return { ok: false, message: "server" }
  }

  const buildingId = data.id as string
  await mergeState(scoped.scope, { ...progress, buildingId, buildingName: name })
  revalidatePath("/buildings")
  return { ok: true, buildingId }
}

/**
 * Step 8, the highest-value screen. Generates the whole unit list from floors ×
 * units-per-floor × numbering style and inserts it in one round trip. The client
 * previewed the same list with the pure generator; the server regenerates rather
 * than trusting the client's array, so the numbers written are the numbers the
 * rules produce. Idempotent on a resume: if units already exist for this
 * building it does not double them.
 */
export async function generateBuildingUnits(
  input: {
    buildingId: string
    floors: number
    unitsPerFloor: number
    style: NumberingStyle
  },
  progress: Partial<OnboardingState>
): Promise<ActionResult & { created?: number }> {
  const scoped = await ownerScope()
  if (!scoped.ok) return scoped.result

  const floors = Math.min(MAX_FLOORS, Math.max(1, Math.floor(input.floors)))
  const perFloor = Math.min(
    MAX_UNITS_PER_FLOOR,
    Math.max(1, Math.floor(input.unitsPerFloor))
  )

  // Resume guard: RLS scopes this to the caller's org, so a stray building id is
  // simply invisible and inserts nothing. Ignore soft-deleted units, or a building
  // whose units were all removed would wrongly count as already populated.
  const { count } = await scoped.scope.supabase
    .from("units")
    .select("id", { count: "exact", head: true })
    .eq("building_id", input.buildingId)
    .is("deleted_at", null)
  if ((count ?? 0) > 0) {
    await mergeState(scoped.scope, progress)
    return { ok: true, created: 0 }
  }

  const generated = generateUnits({ floors, unitsPerFloor: perFloor, style: input.style })
  const rows = generated.map((unit) => ({
    org_id: scoped.scope.orgId,
    building_id: input.buildingId,
    unit_number: unit.unitNumber,
    floor: unit.floor,
  }))

  const { error } = await scoped.scope.supabase.from("units").insert(rows)
  if (error) {
    console.error("[onboarding:units]", error.message)
    return { ok: false, message: "server" }
  }

  await mergeState(scoped.scope, {
    ...progress,
    unitsCreated: rows.length,
    unitStyle: input.style,
  })
  revalidatePath("/units")
  revalidatePath(`/buildings/${input.buildingId}`)
  return { ok: true, created: rows.length }
}

/**
 * Step 9. Invitations are minted through create_invitation (0006), which
 * generates the token server-side, stores only its hash and stamps invited_by
 * from the session. The dispatch that emails the token is §8.13, out of this
 * step; the rows are created so the office's intent is captured and the team
 * screen is not a dead end. Bad or empty addresses are skipped, never refused
 * (§8.14 no blocking validation).
 */
export async function inviteTeam(
  emails: string[],
  progress: Partial<OnboardingState>
): Promise<ActionResult & { invited?: number }> {
  const scoped = await ownerScope()
  if (!scoped.ok) return scoped.result

  const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
  const clean = Array.from(
    new Set(
      emails
        .map((email) => email.trim().toLowerCase())
        .filter((email) => email.length > 0 && looksLikeEmail(email))
    )
  ).slice(0, 20)

  let invited = 0
  for (const email of clean) {
    const { error } = await scoped.scope.supabase.rpc("create_invitation", {
      p_role: "staff",
      p_email: email,
      p_product: "property",
    })
    if (error) {
      console.error("[onboarding:invite]", email, error.message)
      continue
    }
    invited += 1
  }

  await mergeState(scoped.scope, { ...progress, invitesSent: invited })
  return { ok: true, invited }
}

/** Step 10. Marks the wizard finished so the first-run redirect never sends him
 *  back, and records the final step for a defensive resume. */
export async function completeOnboarding(
  progress: Partial<OnboardingState>
): Promise<ActionResult> {
  const scoped = await ownerScope()
  if (!scoped.ok) return scoped.result

  await mergeState(scoped.scope, { ...progress, step: "done" })
  const { error } = await scoped.scope.supabase
    .from("organizations")
    .update({ onboarding_completed_at: new Date().toISOString() })
    .eq("id", scoped.scope.orgId)
  if (error) {
    console.error("[onboarding:complete]", error.message)
    return { ok: false, message: "server" }
  }

  revalidatePath("/", "layout")
  return { ok: true }
}

/** The dashboard checklist's dismiss (§8.14 "once dismissed"). Owner-scoped like
 *  the rest of onboarding_state. */
export async function dismissChecklist(): Promise<ActionResult> {
  const scoped = await ownerScope()
  if (!scoped.ok) return scoped.result
  const ok = await mergeState(scoped.scope, { checklistDismissed: true })
  revalidatePath("/")
  return ok ? { ok: true } : { ok: false, message: "server" }
}

/**
 * DEV ONLY. Clears the completion stamp and saved state so the seeded demo
 * owner can walk the wizard without a fresh org. Refuses outright in production:
 * a live office must never be able to wipe its own setup state. Reachable from
 * the wizard's dev banner.
 */
export async function resetOnboardingForDev(): Promise<ActionResult> {
  if (process.env.NODE_ENV === "production") {
    return { ok: false, message: "forbidden" }
  }
  const scoped = await ownerScope()
  if (!scoped.ok) return scoped.result

  const { error } = await scoped.scope.supabase
    .from("organizations")
    .update({ onboarding_completed_at: null, onboarding_state: {} })
    .eq("id", scoped.scope.orgId)
  if (error) {
    console.error("[onboarding:reset]", error.message)
    return { ok: false, message: "server" }
  }
  revalidatePath("/", "layout")
  return { ok: true }
}
