import { LOGO_MIME_TYPES, sniffLogoMime, type LogoMime } from "@/lib/settings/logo"

/**
 * Profile pictures (§8.12, §15) — the bucket, the ceiling and the object-key
 * convention, shared by the client field and the server upload so both read the
 * same numbers.
 *
 * Deliberately the logo module's twin, and deliberately not a copy of it: the
 * content sniffing is IMPORTED rather than duplicated, because "which bytes are
 * an acceptable image" is one decision and a second copy of it is a second
 * place to forget that SVG is executable markup.
 *
 * What differs from a logo, and why:
 *
 *   - a different bucket, because org-logos is owner-write by policy (0019) and
 *     an avatar is written by the person themselves, whatever their role;
 *   - a smaller ceiling, because an avatar renders at 40px and a 2 MiB one is
 *     always a mistake;
 *   - a per-person key under the org prefix, which is what makes the storage
 *     policies in 0033 self-write: the first folder is still the org (as in
 *     0013, 0019 and 0022) and the second must equal auth.uid().
 */

/** The public bucket created in migration 0033. */
export const USER_AVATAR_BUCKET = "user-avatars"

/**
 * 1 MiB, mirrored on storage.buckets (file_size_limit) in 0033 so the store
 * itself refuses an oversize upload even if a caller bypasses the server
 * action. A security ceiling (§15), not the expected size.
 */
export const MAX_AVATAR_BYTES = 1024 * 1024

/** The same three raster types a logo accepts. SVG is never taken. */
export const AVATAR_MIME_TYPES = LOGO_MIME_TYPES
export type AvatarMime = LogoMime

/** The accept attribute for the file input, from the same list. */
export const AVATAR_ACCEPT = AVATAR_MIME_TYPES.join(",")

/**
 * Content-based type detection from the leading bytes (§15: by content, never
 * by extension or by the multipart header). Re-exported rather than
 * reimplemented — see the note at the top of this file.
 */
export const sniffAvatarMime = sniffLogoMime

/**
 * The object key for a person's picture: `${orgId}/${userId}/avatar`. One fixed
 * name per person means a re-upload overwrites in place rather than
 * accumulating orphans, and the two FOLDERS are exactly what the 0033 policies
 * match against app.current_org_id() and auth.uid().
 *
 * ── why three segments and not two (the bug this fixes) ────────────────────
 *
 * The key was `${orgId}/${userId}` — and every upload was refused, so no
 * colleague could ever set a picture and the whole of #10 was dead at the
 * store. `storage.foldername()` returns the FOLDERS of a key, dropping the last
 * segment because that is the object's own name: for `org/user` it returns
 * {org}, so `(storage.foldername(name))[2]` in the 0033 self-insert policy was
 * NULL, the check was NULL rather than true, and the row never landed.
 *
 * The trailing `avatar` is that object name, which puts the user id back into
 * the FOLDER path where the policy reads it. The policies in 0033 are correct
 * as written and are untouched — this is the app side meeting them, exactly as
 * the org logo's `${orgId}/logo` meets the same [1]-is-the-org rule in 0019.
 * Nothing has to be migrated: the bucket was empty and no user row carried an
 * avatar_url, because the upload had never once succeeded.
 */
export const avatarKey = (orgId: string, userId: string): string =>
  `${orgId}/${userId}/avatar`

/**
 * The initials shown while there is no picture, and whenever one fails to load.
 *
 * Grapheme-aware via Intl.Segmenter where it exists: an Arabic name is not
 * ASCII and `name[0]` on an emoji or a combining pair returns half a character.
 * Two initials at most, because three never fit inside 32px.
 *
 * THE SURNAME SKIPS ITS PARTICLE (founder, round 10). Family names in the
 * Gulf overwhelmingly begin with the definite article — "Al Lawati",
 * "Al-Kindi", «الكندي» — so `slice(0, 2)` gave nearly every roster the same
 * second initial: "Moha Al Lawati" became "MA", and so did half the office.
 * The surname's initial is now the first letter AFTER the article:
 *   - a standalone "Al" / "El" word between the given name and the surname
 *     is stepped over ("Moha Al Lawati" → ML);
 *   - a fused "Al-"/"El-" prefix is stripped ("Sara El-Sayed" → SS);
 *   - the fused Arabic article «ال» is stripped («أحمد الكندي» → «أك»).
 * The GIVEN name is never stripped — "Ali" starts with A-l and is nobody's
 * article — and a strip only happens when at least two characters remain, so
 * a name that IS just the article-shaped word keeps its own first letter.
 */

/** A standalone particle between the given name and the surname. */
const PARTICLE_WORD = /^(?:al|el)$/i

/** Strip a FUSED article — Latin "Al-"/"El-" or Arabic «ال» — from a surname,
 *  only when something substantial (2+ chars) remains to take the letter from. */
const stripArticle = (word: string): string => {
  const latin = /^(?:al|el)-(.{2,})$/i.exec(word)
  if (latin) return latin[1]
  if (word.startsWith("ال") && [...word].length >= 4) return word.slice(2)
  return word
}

export const initialsOf = (name: string | null | undefined): string => {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean)

  if (words.length === 0) return ""

  const firstGrapheme = (word: string): string => {
    if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
      const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" })
      const [first] = segmenter.segment(word)
      if (first) return first.segment
    }
    return [...word][0] ?? ""
  }

  if (words.length === 1) return firstGrapheme(stripArticle(words[0]))

  // The surname is the first word after the given name that is not a
  // standalone particle; if every remaining word is one ("Moha Al"), the
  // last of them still yields an honest letter.
  const rest = words.slice(1)
  const surname = rest.find((word) => !PARTICLE_WORD.test(word)) ?? rest[rest.length - 1]

  return firstGrapheme(words[0]) + firstGrapheme(stripArticle(surname))
}
