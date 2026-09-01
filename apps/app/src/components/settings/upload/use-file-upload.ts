"use client"

import { useCallback, useEffect, useRef, useState } from "react"

/**
 * THE ONE FILE-PICKING HOOK for the settings surface (founder note: the pasted
 * `useFileUpload` reference — drag and drop, validation, object-URL previews,
 * friendly sizes, single-file mode). Written in-repo rather than installed:
 * everything it does is four DOM events, one `URL.createObjectURL` and a size
 * comparison, and a dependency for that would be a dependency to keep.
 *
 * WHAT IT OWNS
 *   - the drag state (enter / over / leave / drop) with a DEPTH COUNTER,
 *     because dragleave fires when the pointer crosses onto a CHILD of the
 *     zone and a naive boolean makes the frame flicker every time the cursor
 *     passes the preview plate inside it;
 *   - validation against the same accept list and byte ceiling the server
 *     enforces, so a refusal is instant and nothing crosses the wire to be
 *     told no. The server still re-checks by SNIFFING THE BYTES
 *     (lib/settings/logo.ts) — that is the check which actually protects the
 *     bucket, and this one is manners;
 *   - a preview object URL revoked on replace AND on unmount.
 *
 * WHY THE URL IS MINTED IN THE HANDLER AND NOT IN AN EFFECT: an effect that
 * derives the URL has to call setState from inside itself, which this codebase
 * lints against outside the stock ui kit (`react-hooks/set-state-in-effect`),
 * and creating the URL during render would be a side effect in a pure phase.
 * So the swap happens where the file arrives — one revoke, one create, one
 * setState — and a single empty-deps effect revokes whatever is still held
 * when the field unmounts.
 *
 * WHAT IT DOES NOT OWN: copy. It takes already-translated sentences and hands
 * back the one that applies, so every visible word still goes through
 * next-intl at the call site (§5) and this file never grows an English string.
 */

/** The two refusals a dropzone issues before anything leaves the browser. */
export type FileUploadErrorCode = "type" | "size"

/** Translated unit abbreviations, so `formatBytes` never invents a word. */
export type FileUploadUnits = { b: string; kb: string; mb: string }

/**
 * Bytes as a person reads them ("2 MB", "480 KB").
 *
 * The numerals are forced to the latn numbering system for Arabic exactly as
 * lib/format.ts does for every other figure in the product: this office writes
 * Arabic prose with Western digits, and a file size is the last place to break
 * that.
 */
export const formatBytes = (
  bytes: number,
  units: FileUploadUnits,
  locale = "en"
): string => {
  const MB = 1024 * 1024
  const KB = 1024
  const nf = new Intl.NumberFormat(locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM", {
    maximumFractionDigits: bytes >= MB ? 1 : 0,
  })
  if (bytes >= MB) return `${nf.format(bytes / MB)} ${units.mb}`
  if (bytes >= KB) return `${nf.format(bytes / KB)} ${units.kb}`
  return `${nf.format(bytes)} ${units.b}`
}

/**
 * Does the file satisfy the accept list? Handles the three forms an accept
 * attribute may take — an exact MIME, a wildcard family, and a dotted
 * extension — so this hook can serve any field, not only the three image ones
 * it has today.
 */
const matchesAccept = (file: File, accept: string): boolean => {
  const rules = accept
    .split(",")
    .map((rule) => rule.trim().toLowerCase())
    .filter(Boolean)
  if (rules.length === 0) return true
  const type = file.type.toLowerCase()
  const name = file.name.toLowerCase()
  return rules.some((rule) => {
    if (rule.startsWith(".")) return name.endsWith(rule)
    if (rule.endsWith("/" + "*")) return type.startsWith(rule.slice(0, -1))
    return type === rule
  })
}

/**
 * Put a file into the element the form posts from — the whole reason a crop or
 * a drop is able to reach the server without any action changing.
 */
export const writeFileInput = (
  input: HTMLInputElement | null,
  file: File | null
) => {
  if (!input) return
  try {
    const dt = new DataTransfer()
    if (file) dt.items.add(file)
    input.files = dt.files
  } catch {
    // Ancient WebKit has no constructible DataTransfer. A dropped file then
    // reaches the server only once the crop step commits, which it always
    // does; clearing still works through the element's own value.
  }
}

export type UseFileUploadOptions = {
  /** The same list the input's accept attribute carries and the bucket allows. */
  accept: string
  /** The byte ceiling, from the same constant the server action reads. */
  maxSize: number
  /** Already-translated sentences, one per refusal. */
  messages: Record<FileUploadErrorCode, string>
  /** Told about every accepted file, and about null when one is cleared. */
  onFile?: (file: File | null) => void
}

export const useFileUpload = ({
  accept,
  maxSize,
  messages,
  onFile,
}: UseFileUploadOptions) => {
  const inputRef = useRef<HTMLInputElement>(null)
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [errorCode, setErrorCode] = useState<FileUploadErrorCode | null>(null)
  /* Enter/leave fire for every descendant the pointer crosses; the depth
     counter is what keeps the frame from blinking mid-drag. */
  const dragDepth = useRef(0)
  /* The live object URL, so unmount can revoke it without the effect having to
     depend on state (see the header note). */
  const urlRef = useRef<string | null>(null)

  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    },
    []
  )

  const take = useCallback(
    (next: File) => {
      if (!matchesAccept(next, accept)) {
        setErrorCode("type")
        return
      }
      if (next.size > maxSize) {
        setErrorCode("size")
        return
      }
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
      const url = URL.createObjectURL(next)
      urlRef.current = url
      setErrorCode(null)
      setPicked({ file: next, url })
      onFile?.(next)
    },
    [accept, maxSize, onFile]
  )

  /** Put the pointer back on the native picker the field's Label points at. */
  const openFileDialog = useCallback(() => inputRef.current?.click(), [])

  const removeFile = useCallback(() => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = null
    setPicked(null)
    setErrorCode(null)
    /* Clearing the element matters as much as clearing state: the form posts
       from it, so a selection left behind would upload after the reader had
       visibly removed it. */
    if (inputRef.current) inputRef.current.value = ""
    onFile?.(null)
  }, [onFile])

  const onInputChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const next = event.target.files?.[0]
      if (next) take(next)
      else removeFile()
    },
    [take, removeFile]
  )

  const dropzoneProps = {
    onDragEnter: (event: React.DragEvent) => {
      event.preventDefault()
      dragDepth.current += 1
      setIsDragging(true)
    },
    onDragOver: (event: React.DragEvent) => {
      // Without this the browser navigates to the file instead of dropping it.
      event.preventDefault()
    },
    onDragLeave: (event: React.DragEvent) => {
      event.preventDefault()
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (dragDepth.current === 0) setIsDragging(false)
    },
    onDrop: (event: React.DragEvent) => {
      event.preventDefault()
      dragDepth.current = 0
      setIsDragging(false)
      const dropped = event.dataTransfer.files?.[0]
      if (!dropped) return
      take(dropped)
      // A dropped file has to reach the ELEMENT the form posts from, not only
      // React state; the crop step overwrites it a beat later with the crop.
      writeFileInput(inputRef.current, dropped)
    },
  }

  return {
    file: picked?.file ?? null,
    previewUrl: picked?.url ?? null,
    isDragging,
    errorCode,
    /** The translated sentence for the current refusal, or null. */
    errorMessage: errorCode ? messages[errorCode] : null,
    inputRef,
    openFileDialog,
    removeFile,
    onInputChange,
    dropzoneProps,
  }
}
