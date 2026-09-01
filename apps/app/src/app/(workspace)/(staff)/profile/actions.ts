"use server"

import { revalidatePath } from "next/cache"

import type { ProfileState } from "@/components/settings/schema"
import { requireSessionUser } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import {
  MAX_AVATAR_BYTES,
  USER_AVATAR_BUCKET,
  avatarKey,
  sniffAvatarMime,
} from "@/lib/settings/avatar"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * "My profile" — a person's own display name and picture (§8.12, #10).
 *
 * ── who may call it ────────────────────────────────────────────────────────
 *
 * Anyone with a session, and only about THEMSELVES. There is no role check
 * here on purpose: setting your own name and face is not a privilege a manager
 * grants. The scope is enforced three times over and none of them trusts an
 * argument from the browser:
 *
 *   - the row is chosen by `.eq("id", user.id)` from the resolved session;
 *   - users_self_update (0006) admits the row only when id = auth.uid();
 *   - the 0006 column grant lists exactly (name, phone, email, language,
 *     avatar_url, last_seen_at, is_active, updated_at) — id and org_id are
 *     absent, so no write from here can move a person between offices or
 *     repoint them at another identity.
 *
 * The storage half is scoped the same way: the object key is built from the
 * session's org and user id, and the 0033 policies re-derive both from
 * app.current_org_id() and auth.uid(), so a crafted key is refused at the store.
 *
 * ── why the file is sniffed ────────────────────────────────────────────────
 *
 * §15: content inspection, never the filename or the multipart header. An
 * avatar renders inside the sidebar of every page in the workspace, which makes
 * it the single most valuable place in the product to land an SVG — so SVG is
 * refused by sniffAvatarMime returning null, exactly as it is for a logo.
 */
export async function saveProfile(
  _prev: ProfileState,
  formData: FormData
): Promise<ProfileState> {
  const user = await requireSessionUser()
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, formError: "readOnly" }

  const rawName = String(formData.get("name") ?? "").trim()
  if (rawName.length === 0) return { ok: false, fieldErrors: { name: "required" } }
  if (rawName.length > 120) return { ok: false, fieldErrors: { name: "tooLong" } }

  const supabase = await createServerSupabase()

  // The picture first, so avatar_url can be written in the same row update as
  // the name and a half-finished save cannot leave a name pointing at an old
  // face. undefined means "leave whatever is stored alone".
  let avatarUrl: string | null | undefined
  const removeAvatar = formData.get("remove_avatar") === "1"
  const file = formData.get("avatar")
  const key = avatarKey(user.orgId, user.id)

  if (removeAvatar) {
    avatarUrl = null
    await supabase.storage.from(USER_AVATAR_BUCKET).remove([key])
  } else if (file instanceof File && file.size > 0) {
    if (file.size > MAX_AVATAR_BYTES) return { ok: false, formError: "avatarTooLarge" }
    const bytes = Buffer.from(await file.arrayBuffer())
    const mime = sniffAvatarMime(bytes)
    if (!mime) return { ok: false, formError: "avatarType" }

    const { error: upErr } = await supabase.storage
      .from(USER_AVATAR_BUCKET)
      .upload(key, bytes, { contentType: mime, upsert: true, cacheControl: "3600" })
    if (upErr) {
      console.error("[profile:avatar]", upErr.message)
      return { ok: false, formError: "avatarUpload" }
    }
    const { data: pub } = supabase.storage.from(USER_AVATAR_BUCKET).getPublicUrl(key)
    // Cache-bust: the key is stable by design (one object per person), so a
    // replaced picture would otherwise be served stale from the CDN edge for an
    // hour — and the one thing a person checks immediately after uploading a
    // photo is whether it changed.
    avatarUrl = `${pub.publicUrl}?t=${Date.now()}`
  }

  const payload: Record<string, unknown> = { name: rawName }
  if (avatarUrl !== undefined) payload.avatar_url = avatarUrl

  const { error } = await supabase.from("users").update(payload).eq("id", user.id)
  if (error) {
    console.error("[profile:save]", error.message)
    return { ok: false, formError: "server" }
  }

  revalidatePath("/profile")
  // The sidebar user block, the team roster and the organisation tree all show
  // this name and this face, so the whole shell re-renders rather than one tab.
  revalidatePath("/", "layout")
  return { ok: true }
}
