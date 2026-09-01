const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

/** Turn a base64 workbook from a server action into a browser download. */
export const downloadXlsx = (fileName: string, base64: string) => {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  triggerDownload(new Blob([bytes], { type: XLSX_MIME }), fileName)
}

/** Download plain text (used for the fix-and-re-upload error file, as CSV). */
export const downloadText = (fileName: string, text: string, mime = "text/csv;charset=utf-8") => {
  // A BOM so Excel opens the Arabic and the commas correctly.
  triggerDownload(new Blob(["﻿" + text], { type: mime }), fileName)
}

const triggerDownload = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}
