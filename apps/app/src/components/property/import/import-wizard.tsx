"use client"

import { useState } from "react"
import {
  ArrowLeftIcon,
  CheckCircle2Icon,
  CheckIcon,
  DownloadIcon,
  FileSpreadsheetIcon,
  Loader2Icon,
  UploadIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { downloadText } from "@/components/property/download"
import {
  commitChunk,
  parseUpload,
  validateUpload,
  type CommitEntry,
} from "@/app/(workspace)/(staff)/import/actions"
import { IMPORT_TYPES, suggestMapping } from "@/lib/import/fields"
import { COMMIT_CHUNK } from "@/lib/import/limits"
import type {
  CommitResult,
  ImportType,
  ValidationSummary,
} from "@/lib/import/types"

import { ColumnMapper } from "./column-mapper"
import { ValidationPreview } from "./validation-preview"

type Stage = "pick" | "map" | "review" | "committing" | "done"

type Parsed = { headers: string[]; rows: Record<string, string>[] }

const mappingStorageKey = (type: ImportType) => `lucent:import:mapping:${type}`

const loadRemembered = (type: ImportType): Record<string, string> => {
  if (typeof window === "undefined") return {}
  try {
    const raw = window.localStorage.getItem(mappingStorageKey(type))
    return raw ? (JSON.parse(raw) as Record<string, string>) : {}
  } catch {
    return {}
  }
}

const remember = (type: ImportType, mapping: Record<string, string>) => {
  try {
    window.localStorage.setItem(mappingStorageKey(type), JSON.stringify(mapping))
  } catch {
    // A private-mode browser without storage is not a reason to fail the import.
  }
}

/**
 * The whole import flow (§8.10): pick a type, upload, map the office's columns
 * onto ours, review exactly what will be created with row-level errors, then
 * commit under the caller's session. State lives here; each step is its own
 * component. Nothing is written until the office presses the final button, and
 * the commit runs in chunks so a large file never blocks one request (§13).
 */
export const ImportWizard = ({
  types,
  readOnly,
}: {
  types: ImportType[]
  readOnly: boolean
}) => {
  const t = useTranslations("property.import")

  const [stage, setStage] = useState<Stage>("pick")
  const [type, setType] = useState<ImportType | null>(null)
  // The type chosen on the pick stage, before a file arrives; the drop zone is
  // armed only once the office has said what the file holds.
  const [pendingType, setPendingType] = useState<ImportType | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [parsed, setParsed] = useState<Parsed | null>(null)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [summary, setSummary] = useState<ValidationSummary | null>(null)
  const [busy, setBusy] = useState(false)
  // A parse failure (an empty template, an unreadable file) rendered INLINE
  // beside the drop zone, not toast-only: a toast can be missed or dismissed,
  // and re-picking the same file must still show why nothing happened.
  const [fileError, setFileError] = useState<string | null>(null)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [result, setResult] = useState<CommitResult | null>(null)

  const reset = () => {
    setStage("pick")
    setType(null)
    setPendingType(null)
    setDragOver(false)
    setParsed(null)
    setMapping({})
    setSummary(null)
    setResult(null)
    setProgress({ done: 0, total: 0 })
    setFileError(null)
  }

  const onFile = async (file: File, forType: ImportType) => {
    setBusy(true)
    setFileError(null)
    try {
      const form = new FormData()
      form.append("file", file)
      const res = await parseUpload(form)
      if (!res.ok) {
        setFileError(t(`parseError.${res.code}`))
        return
      }
      const { headers, rows } = res.sheet
      const suggested = suggestMapping(forType, headers)
      const remembered = loadRemembered(forType)
      for (const [field, header] of Object.entries(remembered)) {
        if (headers.includes(header)) suggested[field] = header
      }
      setType(forType)
      setParsed({ headers, rows })
      setMapping(suggested)
      setSummary(null)
      setStage("map")
      if (res.truncated) toast.warning(t("upload.truncated"))
    } catch {
      setFileError(t("parseError.unreadable"))
    } finally {
      setBusy(false)
    }
  }

  const missingRequired = type
    ? IMPORT_TYPES[type].fields.filter((f) => f.required && !mapping[f.key])
    : []

  const runValidate = async () => {
    if (!type || !parsed) return
    setBusy(true)
    try {
      const next = await validateUpload(type, mapping, parsed.rows)
      remember(type, mapping)
      setSummary(next)
      setStage("review")
    } catch {
      toast.error(t("review.failed"))
    } finally {
      setBusy(false)
    }
  }

  const runCommit = async () => {
    if (!type || !parsed || !summary) return
    const entries: CommitEntry[] = summary.rows
      .filter((r) => r.status === "valid")
      .map((r) => ({ row: r.row, cells: parsed.rows[r.row - 1] }))
    if (entries.length === 0) return

    // Shares must be committed together so the deferred sum-to-100 trigger sees
    // the whole set at once (§9); everything else is chunked for progress (§13).
    const chunks: CommitEntry[][] =
      type === "shares"
        ? [entries]
        : Array.from({ length: Math.ceil(entries.length / COMMIT_CHUNK) }, (_, i) =>
            entries.slice(i * COMMIT_CHUNK, (i + 1) * COMMIT_CHUNK)
          )

    setStage("committing")
    setProgress({ done: 0, total: entries.length })
    const totals: CommitResult = { inserted: 0, failed: 0, errors: [] }

    for (const chunk of chunks) {
      const res = await commitChunk(type, mapping, chunk)
      totals.inserted += res.inserted
      totals.failed += res.failed
      totals.errors.push(...res.errors)
      setProgress((p) => ({ ...p, done: p.done + chunk.length }))
    }

    setResult(totals)
    setStage("done")
    if (totals.inserted > 0) toast.success(t("done.imported", { count: totals.inserted }))
  }

  const downloadErrors = () => {
    if (!type || !parsed || !summary) return
    const errorRows = summary.rows.filter((r) => r.status === "error")
    if (errorRows.length === 0) return
    const headers = [...parsed.headers, t("review.problemColumn")]
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`
    const lines = [headers.map(escape).join(",")]
    for (const row of errorRows) {
      const cells = parsed.headers.map((h) => escape(parsed.rows[row.row - 1]?.[h] ?? ""))
      const problems = row.errors
        .map((e) => `${t(`fields.${e.field}`)}: ${t(`errors.${e.code}`, { ...e.params })}`)
        .join("; ")
      cells.push(escape(problems))
      lines.push(cells.join(","))
    }
    downloadText(`lucent-${type}-errors.csv`, lines.join("\r\n"))
  }

  const commitDisabled =
    readOnly ||
    !summary ||
    summary.valid === 0 ||
    (summary.shareBalance?.length ?? 0) > 0

  // ── stage: pick a type, then drop or browse a file ─────────────────────────
  if (stage === "pick") {
    const armed = pendingType !== null && !busy
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">{t("pick.hint")}</p>
          {/* Centred pills, not a start-ragged grid (note 64): the type
              choices sit as one centred row-set within their section, the
              same alignment the template pills below the card keep. */}
          <div
            role="radiogroup"
            aria-label={t("pick.hint")}
            className="flex flex-wrap justify-center gap-2"
          >
            {types.map((it) => {
              const active = pendingType === it
              return (
                <button
                  key={it}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={busy}
                  onClick={() => setPendingType(it)}
                  className={cn(
                    /* rounded-pill, not rounded-lg (founder note 17: "the
                       Import-from-Excel pills are less round than the rest of
                       the system"). Rung 1 of the radius vocabulary in
                       ui/control.ts — ANYTHING YOU PRESS IS A CAPSULE — and
                       these sit a few pixels above the template downloads and
                       the export pills on the same page, which are <Button>s
                       and therefore already capsules. A 20px corner beside a
                       fully round one is exactly the drift note 19 named.
                       px-4 with it: a capsule's round ends eat into the label's
                       room, so the box breathes the way Button's own sizes do
                       rather than keeping the rectangle's tighter lane. */
                    "flex cursor-pointer items-center gap-2.5 rounded-pill border px-4 py-2.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                    /* Chosen and hover both live in the brand wash — the
                       app's decision surface — never the icy `--accent` blue
                       (founder note f: wool/ink family only). */
                    active
                      ? "border-ring bg-brand-wash"
                      : "border-border bg-card hover:bg-brand-wash/60"
                  )}
                >
                  <FileSpreadsheetIcon aria-hidden className="text-muted-foreground" />
                  <span className="flex-1 text-start font-medium">{t(`types.${it}`)}</span>
                  {/* The "Managers and owners" badge is gone (founder note 34:
                      remove the pills entirely) — the type list is already
                      role-filtered server-side (importableTypes), so a pill a
                      reader can see is a pill they may use, and the tag only
                      restated that in clutter. */}
                  {active && <CheckIcon aria-hidden className="size-4 text-brand-ink" />}
                </button>
              )
            })}
          </div>
        </div>

        {/* The drop zone: idle → drag-over → parsing, each visibly distinct.
            A plain label too, so clicking it opens the file picker — drag and
            drop is an accelerator, never the only path. */}
        <label
          data-drag={dragOver || undefined}
          onDragOver={(e) => {
            e.preventDefault()
            if (armed) setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragOver(false)
            const file = e.dataTransfer.files?.[0]
            if (file && pendingType && !busy) onFile(file, pendingType)
          }}
          aria-disabled={!armed}
          className={cn(
            "flex min-h-36 flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed p-6 text-center transition-[border-color,background-color] duration-200",
            armed
              ? "cursor-pointer border-border bg-muted/40 hover:border-ring/60 hover:bg-brand-wash/40"
              : "cursor-not-allowed border-border/70 bg-muted/20",
            dragOver && "border-ring bg-brand-wash/70"
          )}
        >
          {busy ? (
            <>
              <Loader2Icon aria-hidden className="size-5 animate-spin text-brand-ink" />
              <span className="text-sm font-medium">{t("upload.parsing")}</span>
            </>
          ) : (
            <>
              <UploadIcon
                aria-hidden
                className={cn(
                  "size-5 text-muted-foreground transition-colors",
                  dragOver && "text-brand-ink"
                )}
              />
              <span className="text-sm font-medium">
                {pendingType
                  ? t("upload.dropTitle", { type: t(`types.${pendingType}`) })
                  : t("upload.chooseFirst")}
              </span>
              <span className="text-xs text-muted-foreground">{t("upload.dropHint")}</span>
            </>
          )}
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            className="sr-only"
            disabled={!armed}
            onChange={(e) => {
              const file = e.target.files?.[0]
              // Clear the value so re-picking the SAME file fires onChange
              // again — without this a retry after an error is silent.
              e.target.value = ""
              if (file && pendingType) onFile(file, pendingType)
            }}
          />
        </label>

        {/* role="alert": announced on arrival, and it stays until the next
            attempt — unlike the toast the walker never saw. */}
        {fileError && (
          <p role="alert" className="text-sm text-destructive-ink">
            {fileError}
          </p>
        )}
      </div>
    )
  }

  const steps = [t("steps.upload"), t("steps.map"), t("steps.review"), t("steps.done")]

  // ── stage: map columns ─────────────────────────────────────────────────────
  if (stage === "map" && type && parsed) {
    return (
      <div className="flex flex-col gap-4">
        <WizardSteps current={2} labels={steps} />
        <StageHead
          onBack={reset}
          backLabel={t("back")}
          title={t("map.title", { type: t(`types.${type}`) })}
          subtitle={t("map.rowsFound", { count: parsed.rows.length })}
        />
        <ColumnMapper
          type={type}
          headers={parsed.headers}
          mapping={mapping}
          onChange={setMapping}
        />
        {missingRequired.length > 0 && (
          <p className="text-sm text-destructive-ink">
            {t("map.missingRequired", {
              fields: missingRequired.map((f) => t(`fields.${f.key}`)).join(", "),
            })}
          </p>
        )}
        <div className="flex gap-2">
          <Button onClick={runValidate} disabled={busy || missingRequired.length > 0}>
            {busy ? t("map.validating") : t("map.validate")}
          </Button>
        </div>
      </div>
    )
  }

  // ── stage: review ──────────────────────────────────────────────────────────
  if (stage === "review" && type && summary) {
    return (
      <div className="flex flex-col gap-4">
        <WizardSteps current={3} labels={steps} />
        <StageHead
          onBack={() => setStage("map")}
          backLabel={t("back")}
          title={t("review.title", { type: t(`types.${type}`) })}
        />
        <ValidationPreview type={type} summary={summary} />
        {readOnly && <p className="text-sm text-overdue">{t("commit.readOnly")}</p>}
        <div className="flex flex-wrap gap-2">
          <Button onClick={runCommit} disabled={commitDisabled}>
            {t("commit.button", { count: summary.valid })}
          </Button>
          {summary.errors > 0 && (
            <Button variant="outline" onClick={downloadErrors}>
              <DownloadIcon aria-hidden />
              {t("review.downloadErrors", { count: summary.errors })}
            </Button>
          )}
        </div>
      </div>
    )
  }

  // ── stage: committing ──────────────────────────────────────────────────────
  if (stage === "committing") {
    const pct = progress.total === 0 ? 0 : Math.round((progress.done / progress.total) * 100)
    return (
      <div className="flex flex-col gap-3">
        <WizardSteps current={4} labels={steps} />
        <div className="flex items-center gap-2">
          <Loader2Icon aria-hidden className="size-4 animate-spin text-brand-ink" />
          <p className="text-sm font-medium">{t("commit.committing")}</p>
        </div>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          className="h-2 w-full overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-primary transition-[inline-size] duration-200"
            style={{ inlineSize: `${pct}%` }}
          />
        </div>
        <p className="numeric text-sm text-muted-foreground tabular-nums">
          {t("commit.progress", { done: progress.done, total: progress.total })}
        </p>
      </div>
    )
  }

  // ── stage: done ────────────────────────────────────────────────────────────
  if (stage === "done" && result) {
    return (
      <div className="flex flex-col items-start gap-4">
        <WizardSteps current={4} labels={steps} />
        <div className="flex items-center gap-2">
          <CheckCircle2Icon aria-hidden className="size-5 text-cleared" />
          <p className="heading text-base">{t("done.title")}</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <Badge variant="cleared">{t("done.inserted", { count: result.inserted })}</Badge>
          {result.failed > 0 && (
            <Badge variant="bounced">{t("done.failed", { count: result.failed })}</Badge>
          )}
        </div>
        {result.errors.length > 0 && (
          <p className="text-sm text-muted-foreground">{t("done.retryHint")}</p>
        )}
        <Button variant="outline" onClick={reset}>
          {t("done.importAnother")}
        </Button>
      </div>
    )
  }

  return null
}

/**
 * The four-step trail (upload → map → review → import), so the office always
 * knows where in the flow it stands. Passed steps show a check, the current
 * one is emphasised and announced via aria-current.
 */
const WizardSteps = ({ current, labels }: { current: number; labels: string[] }) => (
  <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
    {labels.map((label, i) => {
      const n = i + 1
      const state = n < current ? "done" : n === current ? "current" : "todo"
      return (
        <li
          key={label}
          className="flex items-center gap-2"
          aria-current={state === "current" ? "step" : undefined}
        >
          <span
            className={cn(
              "numeric inline-flex size-5 items-center justify-center rounded-full border text-[0.65rem]",
              state === "done" && "border-transparent bg-primary text-primary-foreground",
              state === "current" && "border-ring text-foreground",
              state === "todo" && "border-border"
            )}
          >
            {state === "done" ? <CheckIcon aria-hidden className="size-3" /> : n}
          </span>
          <span className={state === "current" ? "font-medium text-foreground" : undefined}>
            {label}
          </span>
          {n < labels.length && <span aria-hidden className="h-px w-4 bg-border" />}
        </li>
      )
    })}
  </ol>
)

const StageHead = ({
  onBack,
  backLabel,
  title,
  subtitle,
}: {
  onBack: () => void
  backLabel: string
  title: string
  subtitle?: string
}) => (
  <div className="flex items-start gap-2">
    <Button variant="ghost" size="icon-sm" onClick={onBack} aria-label={backLabel}>
      <ArrowLeftIcon aria-hidden className="rtl:-scale-x-100" />
    </Button>
    <div className="min-w-0">
      <h2 className="heading text-base">{title}</h2>
      {subtitle && <p className="numeric text-sm text-muted-foreground">{subtitle}</p>}
    </div>
  </div>
)
