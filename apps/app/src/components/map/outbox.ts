"use client"

/**
 * THE OUTBOX (founder brief §3, offline-first). Every write the map makes —
 * a capture, an edit, a call logged, a photo, a voice note — is put HERE
 * first, in IndexedDB on the phone, and only then sent. A capture therefore
 * works with no signal at all, survives the tab being closed, and is sent
 * when the network comes back, in the order it was made.
 *
 * Every entry carries the id the phone generated for its row, and every door
 * on the server is idempotent by that id, so a resend after a timeout that
 * actually succeeded changes nothing.
 *
 * Sending: strictly in order (a voice note must not arrive before its pin).
 * A network failure or a 5xx stops the line and retries with backoff —
 * 2 s, 4 s, 8 s … up to 5 minutes. A 4xx is the server saying "this will
 * never work" (a deleted pin, a bad value): that entry is set aside as
 * failed, shown to the founder, and the line moves on. A 401 means the
 * session lapsed or two-factor is needed: the line stops until it is fixed.
 */

export type OutboxOp =
  | "capture"
  | "update"
  | "visit"
  | "media"
  | "delete"
  | "convert"
  | "track"
  | "contact"
  | "contact-delete"

export type OutboxEntry = {
  key: string
  seq: number
  op: OutboxOp
  body: Record<string, unknown>
  /** media only: the photo or voice note itself */
  blob?: Blob
  attempts: number
  nextAt: number
  createdAt: number
  failed?: boolean
  error?: string
}

export type OutboxState = {
  entries: OutboxEntry[]
  online: boolean
  syncing: boolean
  /** the session needs attention before anything more can be sent */
  blocked: "auth" | null
}

export type SentResult = { entry: OutboxEntry; response: unknown }

const DB_NAME = "lucent-map"
const STORE = "outbox"
const API = "/admin/map/api"

// ── IndexedDB, with an in-memory fallback (private windows, blocked storage) ──

let dbPromise: Promise<IDBDatabase | null> | null = null
const memory = new Map<string, OutboxEntry>()

const openDb = (): Promise<IDBDatabase | null> => {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null)
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "key" })
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return dbPromise
}

const tx = async <T,>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T> | null): Promise<T | null> => {
  const db = await openDb()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const t = db.transaction(STORE, mode)
      const req = run(t.objectStore(STORE))
      t.oncomplete = () => resolve(req ? (req.result as T) : null)
      t.onerror = () => resolve(null)
      t.onabort = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

const putEntry = async (entry: OutboxEntry) => {
  memory.set(entry.key, entry)
  await tx("readwrite", (s) => s.put(entry))
}

const deleteEntry = async (key: string) => {
  memory.delete(key)
  await tx("readwrite", (s) => s.delete(key))
}

const allEntries = async (): Promise<OutboxEntry[]> => {
  const stored = await tx<OutboxEntry[]>("readonly", (s) => s.getAll() as IDBRequest<OutboxEntry[]>)
  if (stored) for (const e of stored) if (!memory.has(e.key)) memory.set(e.key, e)
  return [...memory.values()].sort((a, b) => a.seq - b.seq)
}

// ── the queue ───────────────────────────────────────────────────────────────

type Listener = (state: OutboxState) => void
type SentListener = (result: SentResult) => void

const listeners = new Set<Listener>()
const sentListeners = new Set<SentListener>()
let state: OutboxState = { entries: [], online: true, syncing: false, blocked: null }
let seqCounter = Date.now() * 1000
let running = false
let timer: ReturnType<typeof setTimeout> | null = null
let started = false

const emit = () => listeners.forEach((l) => l(state))

const refresh = async () => {
  state = { ...state, entries: await allEntries() }
  emit()
}

export const subscribeOutbox = (listener: Listener): (() => void) => {
  listeners.add(listener)
  listener(state)
  start()
  return () => listeners.delete(listener)
}

/** Hear back from each send that succeeded (the capture's nearby pins, a conversion's id…). */
export const onOutboxSent = (listener: SentListener): (() => void) => {
  sentListeners.add(listener)
  return () => sentListeners.delete(listener)
}

export const newId = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
        (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16)
      )

export const enqueue = async (op: OutboxOp, body: Record<string, unknown>, blob?: Blob): Promise<OutboxEntry> => {
  seqCounter += 1
  const entry: OutboxEntry = {
    key: newId(),
    seq: seqCounter,
    op,
    body,
    blob,
    attempts: 0,
    nextAt: 0,
    createdAt: Date.now(),
  }
  await putEntry(entry)
  await refresh()
  kick()
  return entry
}

/** Drop one entry (a failed one the founder gave up on, or a capture undone). */
export const discard = async (key: string) => {
  await deleteEntry(key)
  await refresh()
}

/** Rewrite queued entries in place (the duplicate guard re-targets a voice note). */
export const rewrite = async (match: (e: OutboxEntry) => boolean, change: (e: OutboxEntry) => OutboxEntry) => {
  for (const e of await allEntries()) if (match(e)) await putEntry(change(e))
  await refresh()
}

export const retryAll = async () => {
  for (const e of await allEntries()) await putEntry({ ...e, failed: false, nextAt: 0, error: undefined })
  state = { ...state, blocked: null }
  await refresh()
  kick()
}

const backoff = (attempts: number) => Math.min(2000 * 2 ** Math.max(0, attempts - 1), 5 * 60_000)

const send = async (entry: OutboxEntry): Promise<Response> => {
  const signal = AbortSignal.timeout(entry.op === "media" ? 60_000 : 20_000)
  if (entry.op === "media") {
    const form = new FormData()
    form.set("kind", String(entry.body.kind))
    form.set("id", String(entry.body.id))
    form.set("mediaId", String(entry.body.mediaId))
    if (entry.blob) form.set("file", entry.blob, String(entry.body.name ?? "file"))
    return fetch(`${API}/media`, { method: "POST", body: form, signal, credentials: "same-origin" })
  }
  return fetch(`${API}/${entry.op}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(entry.body),
    signal,
    credentials: "same-origin",
  })
}

const schedule = (ms: number) => {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    void flush()
  }, ms)
}

export const kick = () => schedule(0)

export const flush = async () => {
  if (running) return
  running = true
  state = { ...state, syncing: true }
  emit()
  let lastOp: OutboxOp | null = null
  try {
    for (const entry of await allEntries()) {
      if (entry.failed) continue
      if (state.blocked) break
      if (typeof navigator !== "undefined" && navigator.onLine === false) break
      const wait = entry.nextAt - Date.now()
      if (wait > 0) {
        schedule(wait)
        break
      }
      // the free geocoder asks for a second between lookups; a burst of
      // offline captures is spaced to honour it
      if (lastOp === "capture" && entry.op === "capture") await new Promise((r) => setTimeout(r, 1100))

      let res: Response | null = null
      try {
        res = await send(entry)
      } catch {
        res = null
      }

      if (res && res.ok) {
        const response = await res.json().catch(() => null)
        await deleteEntry(entry.key)
        sentListeners.forEach((l) => l({ entry, response }))
        lastOp = entry.op
        await refresh()
        continue
      }

      const status = res?.status ?? 0
      if (status === 401 || status === 403) {
        // signed out, or two-factor lapsed: nothing further can succeed yet
        state = { ...state, blocked: "auth" }
        await putEntry({ ...entry, error: `http_${status}` })
        await refresh()
        break
      }
      if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
        const reason = await res!.json().then((j: { error?: string }) => j.error).catch(() => undefined)
        await putEntry({ ...entry, failed: true, error: reason ?? `http_${status}` })
        await refresh()
        continue
      }
      const attempts = entry.attempts + 1
      await putEntry({ ...entry, attempts, nextAt: Date.now() + backoff(attempts), error: status ? `http_${status}` : "offline" })
      await refresh()
      schedule(backoff(attempts))
      break
    }
  } finally {
    running = false
    state = { ...state, syncing: false }
    emit()
  }
}

const start = () => {
  if (started || typeof window === "undefined") return
  started = true
  state = { ...state, online: navigator.onLine !== false }
  window.addEventListener("online", () => {
    state = { ...state, online: true }
    emit()
    kick()
  })
  window.addEventListener("offline", () => {
    state = { ...state, online: false }
    emit()
  })
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") kick()
  })
  setInterval(() => kick(), 20_000)
  void refresh().then(kick)
}
