import type { Locale } from "@/i18n/config"
import type { ProductRole, SessionUser } from "@/lib/auth"
import { displayName } from "@/lib/format"
import { ALL_MODULES, type OrgModule } from "@/lib/modules"
import { orgDisplayName, type OrgContext } from "@/lib/org"

export type WorkspaceChrome = {
  orgName: string
  logoUrl: string | null
  /** The wide horizontal lockup (founder note 48), for the EXPANDED rail's
   *  head alone; null — nothing uploaded yet, or 0039 not deployed — keeps
   *  the round mark + name, and the two nulls read the same on purpose. */
  logoWideUrl: string | null
  /**
   * The signed-in person, for the chrome's own user block. `userId` rides along
   * so the block can link to that person's own profile surface without the
   * sidebar re-reading the session (Phase 6 #10); `avatarUrl` is the public
   * storage URL of their picture, null until they set one.
   *
   * `userName` is ALREADY IN THE READER'S LANGUAGE — users.name_ar under Arabic
   * (0036), users.name otherwise, and users.name whenever the Arabic form is
   * missing. Every surface the chrome draws a person on takes it from here: the
   * header's greeting, the rail's user block, the user menu, and the initials
   * the avatar falls back to. So the office cannot be greeted "Hello, ناصر!" on
   * an English screen or "مرحبا، Nasser!" on an Arabic one.
   */
  userId: string
  userName: string | null
  avatarUrl: string | null
  propertyRole: ProductRole | null
  isReadOnly: boolean
  /** What the office sees (0071): its plan's module, or both. */
  modules: OrgModule[]
}

/**
 * The single place the chrome reads the tenancy and auth types, so a change
 * to their shape is a one-file fix rather than a hunt through the layouts.
 *
 * The user is required, not nullable: the staff shell is only ever rendered
 * behind requireSessionUser(), and accepting null here is what let an
 * anonymous visitor be handed a shell with the office's name in it.
 */
export const workspaceChrome = (
  org: OrgContext,
  user: SessionUser,
  locale: Locale
): WorkspaceChrome => ({
  orgName: orgDisplayName(org, locale),
  logoUrl: org.logoUrl ?? null,
  logoWideUrl: org.logoWideUrl ?? null,
  userId: user.id,
  // The same rule that names a building or an owner (lib/format), applied to a
  // person now that public.users carries both scripts. `|| null` because a
  // nameless row must stay nameless: the greeting is dropped rather than
  // rendered as "Hello, !".
  userName: displayName(user.name, user.nameAr, locale) || null,
  avatarUrl: user.avatarUrl ?? null,
  propertyRole: user.roles.property ?? null,
  isReadOnly: org.isReadOnly,
  // a context encoded before 0071 carries no list: it shows everything
  modules: org.modules ?? [...ALL_MODULES],
})
