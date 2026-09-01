"use client"

import { useTranslations } from "next-intl"

import { ImageUploadField } from "@/components/settings/upload/image-upload-field"
import { Avatar } from "@/components/ui/avatar"
import { AVATAR_ACCEPT, MAX_AVATAR_BYTES } from "@/lib/settings/avatar"

/** A face is stored at the same canonical square the org mark uses. */
const AVATAR_PX = 512

/**
 * The profile-picture field: the current face, a dropzone to replace it, a
 * CROP, and a way to remove it — the same instrument the two logo fields wear
 * (founder's upload note: "the logo and wide logo and profile picture").
 *
 * WHAT CHANGED, AND WHY IT MATTERS MOST HERE. This field had no crop at all: a
 * photograph went up exactly as the phone took it and the round frame chopped
 * it wherever the subject happened to fall, which is how a roster ends up full
 * of foreheads and shoulders. Now the frame is ROUND while the person is
 * positioning it — the crop they are choosing is literally the crop they will
 * get, everywhere the avatar appears — and the export is a 512×512 JPEG.
 *
 * JPEG rather than PNG, only here: a face is a photograph, PNG is lossless,
 * and a lossless 512×512 photograph can land within sight of the avatar
 * bucket's 1 MiB ceiling (lib/settings/avatar.ts), while the same crop as JPEG
 * is roughly a tenth of it. JPEG is already one of the three types the bucket
 * and the byte-sniffing server check accept, so nothing about the upload path
 * changes — the object key `${orgId}/${userId}/avatar` and the `remove_avatar`
 * flag are exactly as they were. Logos keep PNG: a mark needs transparency.
 *
 * The plate is the shared Avatar primitive at its largest step, not a
 * hand-rolled copy: this preview promises "here is how your picture will look
 * everywhere", and it can only keep that promise if it IS the component used
 * everywhere. `alt` is set rather than empty because nothing here says the
 * person's name; this picture is the field's own content.
 *
 * THE ONE SIZE THE LISTS AGREED ON DOES NOT APPLY HERE, ON PURPOSE (founder,
 * this round: "every avatar in settings one size"). The roster and the
 * Organisation card are both "md" now because they are LISTS of the same
 * people on the same screen, and two scales there read as two classes of
 * colleague. This is not a list entry — it is the crop the person is choosing,
 * and a 40px preview cannot show anybody whether their own face is centred in
 * the frame. So it stays "xl". The thing that must not vary between them is
 * the TREATMENT, and that is not a call-site choice at all: neither this field
 * nor either list passes a tint, so all three wear the primitive's one pastel.
 */
export const AvatarField = ({
  currentAvatarUrl,
  name,
}: {
  currentAvatarUrl: string | null
  /** For the initials fallback, so the empty state is the real one. */
  name: string
}) => {
  const t = useTranslations("property.profile")

  return (
    <ImageUploadField
      id="avatar"
      name="avatar"
      label={t("photo")}
      currentUrl={currentAvatarUrl}
      accept={AVATAR_ACCEPT}
      maxSize={MAX_AVATAR_BYTES}
      targetWidth={AVATAR_PX}
      targetHeight={AVATAR_PX}
      round
      outputType="image/jpeg"
      aspect="round"
      removeName="remove_avatar"
      hint={t("photoHint")}
      renderPreview={(src) => (
        <Avatar
          src={src}
          name={name}
          size="xl"
          alt={t("photoPreviewAlt")}
        />
      )}
    />
  )
}
