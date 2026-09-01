"use client"

import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { FileTextIcon, ImageIcon, Trash2Icon, UploadIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { Avatar } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { Select } from "@/components/ui/select"
import { undoToast } from "@/lib/undo-toast"
import { cn } from "@/lib/utils"

import {
  restoreDocument,
  setDocumentVisibility,
  softDeleteDocument,
  uploadDocument,
} from "./actions"
import {
  DOCUMENT_CATEGORIES,
  OWNER_REACHABLE_ENTITY_TYPES,
  TENANT_REACHABLE_ENTITY_TYPES,
  type DocumentItem,
  type UploadEntityType,
} from "./schema"

/**
 * The Documents card on a tenant, unit or building detail page: upload
 * (drag-drop or browse, staff+), the list with download through the signed-URL
 * hop, and the manager-only controls — visibility toggles and delete — that
 * mirror 0006's policies exactly. Staff see no toggles and no delete because
 * the guard_document_visibility trigger and the staff update policy refuse
 * both; the UI never offers what the database denies (§2, §15).
 */

const MAX_BYTES = 5 * 1024 * 1024

/** File size with Western digits, unit chosen for a short readout. */
const formatSize = (bytes: number | null): string | null => {
  if (bytes == null || bytes < 0) return null
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** A cheap client-side pre-check; the server action re-sniffs the content. */
const looksAcceptable = (file: File): boolean => {
  if (file.size === 0 || file.size > MAX_BYTES) return false
  if (file.type === "application/pdf" || file.type === "image/jpeg") return true
  return /\.(pdf|jpe?g)$/i.test(file.name)
}

const KNOWN_CATEGORIES: ReadonlySet<string> = new Set(DOCUMENT_CATEGORIES)

export const DocumentsCard = ({
  entityType,
  entityId,
  documents,
  canUpload,
  canManage,
}: {
  entityType: UploadEntityType
  entityId: string
  documents: DocumentItem[]
  /** Staff+ and the org is not read-only. */
  canUpload: boolean
  /** Manager+ and the org is not read-only. */
  canManage: boolean
}) => {
  const t = useTranslations("documents")
  const router = useRouter()
  const [pending, start] = useTransition()
  const [dragging, setDragging] = useState(false)
  const [category, setCategory] = useState<string>("other")
  const fileInput = useRef<HTMLInputElement>(null)

  const upload = (file: File | null) => {
    if (!file) return
    if (!looksAcceptable(file)) {
      toast.error(t("toast.invalidFile"))
      return
    }
    const formData = new FormData()
    formData.set("entity_type", entityType)
    formData.set("entity_id", entityId)
    formData.set("category", category)
    formData.set("file", file)
    start(async () => {
      const result = await uploadDocument(formData)
      if (result.ok) {
        toast.success(t("toast.uploaded"))
        router.refresh()
      } else {
        toast.error(
          result.message === "invalidFile" ? t("toast.invalidFile") : t("toast.failed")
        )
      }
    })
  }

  const toggleVisibility = (doc: DocumentItem, audience: "tenant" | "owner") =>
    start(async () => {
      const visible =
        audience === "tenant" ? !doc.visibleToTenant : !doc.visibleToOwner
      const result = await setDocumentVisibility(
        { documentId: doc.id, entityType, entityId },
        audience,
        visible
      )
      if (result.ok) {
        router.refresh()
      } else {
        toast.error(t("toast.failed"))
      }
    })

  const remove = (doc: DocumentItem) =>
    start(async () => {
      const target = { documentId: doc.id, entityType, entityId }
      const result = await softDeleteDocument(target)
      if (!result.ok) {
        toast.error(t("toast.failed"))
        return
      }
      router.refresh()
      undoToast({
        message: t("toast.deleted"),
        undoLabel: t("toast.undo"),
        onUndo: () =>
          start(async () => {
            const restored = await restoreDocument(target)
            if (restored.ok) {
              toast.success(t("toast.restored"))
              router.refresh()
            } else {
              toast.error(t("toast.failed"))
            }
          }),
      })
    })

  return (
    // The founder plane: porcelain at radius 27, no border and no shadow, so a
    // documents card sits beside a record page other cards as one surface.
    <RecordCard as="section">
      <RecordCardHeader title={t("title")} />
      <div className="flex flex-col gap-4">
        {canUpload && (
          <div
            onDragOver={(event) => {
              event.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault()
              setDragging(false)
              upload(event.dataTransfer.files?.[0] ?? null)
            }}
            className={cn(
              "flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-dashed px-4 py-3 transition-colors",
              dragging ? "border-brand-ink bg-brand-wash" : "border-border bg-muted/40"
            )}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <UploadIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <p className="text-sm text-muted-foreground">
                {pending ? t("uploading") : t("dropHint")}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {/* The native file input paints its own text in the browser's
                  language, not the page's (§5): keep it hidden and drive it
                  from translated controls. */}
              <input
                ref={fileInput}
                type="file"
                accept="application/pdf,image/jpeg,.pdf,.jpg,.jpeg"
                className="sr-only"
                aria-label={t("browse")}
                onChange={(event) => {
                  upload(event.target.files?.[0] ?? null)
                  event.target.value = ""
                }}
              />
              <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <span className="sr-only">{t("category")}</span>
                <Select
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  className="w-auto"
                  disabled={pending}
                >
                  {DOCUMENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {t(`categories.${c}`)}
                    </option>
                  ))}
                </Select>
              </label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() => fileInput.current?.click()}
              >
                {t("browse")}
              </Button>
            </div>
          </div>
        )}

        {documents.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        ) : (
          <ul className="flex flex-col">
            {documents.map((doc) => {
              const Icon = doc.mimeType === "image/jpeg" ? ImageIcon : FileTextIcon
              const size = formatSize(doc.fileSize)
              /* The uploader is no longer joined into this string: a file in an
                 office is a thing a PERSON put there (#10), so their face and
                 name are their own run at the end of the line, with the avatar
                 beside the name rather than a bare " · by Layla". */
              const meta = [
                KNOWN_CATEGORIES.has(doc.category)
                  ? t(`categories.${doc.category}`)
                  : doc.category,
                size,
                doc.uploadedAtLabel,
              ].filter(Boolean)
              return (
                <li
                  key={doc.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-hairline py-3 first:border-0 first:pt-0 last:pb-0"
                >
                  <Icon
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    {/* Opens through the staff signed-URL hop (§15) — the
                        stored key is never a browsable URL. */}
                    <a
                      href={`/documents/${doc.id}/file`}
                      target="_blank"
                      rel="noreferrer"
                      className="block truncate text-sm font-medium text-brand-ink hover:underline"
                      title={t("download")}
                    >
                      {doc.fileName}
                    </a>
                    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
                      <span>{meta.join(" · ")}</span>
                      {doc.uploader && (
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span aria-hidden>·</span>
                          {/* Decorative: the name is in the very next span, so
                              a screen reader that also announced the picture
                              would read the person twice. */}
                          <Avatar
                            src={doc.uploaderAvatarUrl}
                            name={doc.uploader}
                            size="xs"
                          />
                          <span className="truncate">
                            {t("uploadedBy", { name: doc.uploader })}
                          </span>
                        </span>
                      )}
                    </p>
                  </div>
                  {canManage && (
                    <div className="flex shrink-0 items-center gap-3">
                      {/* Only the audiences 0006's visibility helpers can
                          actually resolve for this entity get a switch. */}
                      {TENANT_REACHABLE_ENTITY_TYPES.has(doc.entityType) && (
                        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            checked={doc.visibleToTenant}
                            disabled={pending}
                            onChange={() => toggleVisibility(doc, "tenant")}
                          />
                          {t("visibleToTenant")}
                        </label>
                      )}
                      {OWNER_REACHABLE_ENTITY_TYPES.has(doc.entityType) && (
                        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            checked={doc.visibleToOwner}
                            disabled={pending}
                            onChange={() => toggleVisibility(doc, "owner")}
                          />
                          {t("visibleToOwner")}
                        </label>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={pending}
                        onClick={() => remove(doc)}
                        className="text-muted-foreground hover:text-destructive-ink"
                        aria-label={t("delete")}
                      >
                        <Trash2Icon aria-hidden />
                      </Button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </RecordCard>
  )
}
