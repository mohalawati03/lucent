"use client"

/**
 * THE TAB IS THE UNIT OF LIFE (founder, 0046). A visitor's private demo copy
 * belongs to the browser TAB that created it, and this is how a tab knows its
 * own: sessionStorage — per tab, kept across reloads, gone when the tab closes
 * — holds the copy's ticket (id + the secret whose hash the server keeps).
 *
 *   • A page in the demo that finds its ticket says "alive" and carries on.
 *   • A page that finds NO ticket for the copy its session is in asks the
 *     other demo tabs (BroadcastChannel) whether one of them owns it — a link
 *     opened in a new tab is the same visit, so the owner hands its ticket
 *     over. Silence means the owning tab is gone: the copy is ended, the
 *     device is wiped, and the visitor starts again at the picker. That is
 *     "close the tab and it's gone", enforced in the browser.
 *   • Leaving a page sends a farewell beacon; the server waits ten minutes
 *     (a reload says "alive" again at once) and then deletes the copy. That is
 *     the same promise, enforced on the server.
 */

import type { SandboxTicket } from "@/lib/demo-sandbox"

const TICKET_KEY = "lucent-demo-ticket"
const CHANNEL = "lucent-demo"

export type { SandboxTicket }

/** Fired on this tab whenever its ticket changes, for useSyncExternalStore. */
const TICKET_EVENT = "lucent-demo-ticket"

/** The raw stored ticket — a stable string snapshot for useSyncExternalStore. */
export const readTicketRaw = (): string | null => {
  try {
    return window.sessionStorage.getItem(TICKET_KEY)
  } catch {
    return null
  }
}

export const parseTicket = (raw: string | null): SandboxTicket | null => {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<SandboxTicket>
    return typeof parsed.id === "string" && typeof parsed.secret === "string"
      ? { id: parsed.id, secret: parsed.secret }
      : null
  } catch {
    return null
  }
}

export const readTicket = (): SandboxTicket | null => parseTicket(readTicketRaw())

export const subscribeTicket = (onChange: () => void): (() => void) => {
  window.addEventListener(TICKET_EVENT, onChange)
  return () => window.removeEventListener(TICKET_EVENT, onChange)
}

export const writeTicket = (ticket: SandboxTicket): void => {
  try {
    window.sessionStorage.setItem(TICKET_KEY, JSON.stringify(ticket))
  } catch {
    // Private mode with storage disabled: the copy still works this visit.
  }
  window.dispatchEvent(new Event(TICKET_EVENT))
}

export const clearTicket = (): void => {
  try {
    window.sessionStorage.removeItem(TICKET_KEY)
  } catch {
    /* nothing to clear */
  }
  window.dispatchEvent(new Event(TICKET_EVENT))
}

/**
 * Everything this demo origin kept on the device: the whole of localStorage
 * (the demo host is its own origin, so none of it belongs to anything else —
 * display currency, recent searches, PDF options) and the ticket. Cookies are
 * the server's to reset, and it does (see startDemo and the proxy).
 */
export const wipeDevice = (): void => {
  try {
    window.localStorage.clear()
  } catch {
    /* storage disabled */
  }
  clearTicket()
}

/** One small POST to the demo endpoint. keepalive so it survives a navigation. */
export const demoSignal = (action: "alive" | "closing" | "end", ticket?: SandboxTicket | null) =>
  fetch("/api/demo", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, ticket: ticket ?? null }),
    keepalive: true,
    cache: "no-store",
  }).catch(() => undefined)

/** The farewell: a beacon, because it is the one request a closing tab is allowed to finish. */
export const demoFarewell = (ticket: SandboxTicket | null): void => {
  const body = JSON.stringify({ action: "closing", ticket })
  try {
    if (navigator.sendBeacon?.("/api/demo", new Blob([body], { type: "application/json" }))) return
  } catch {
    /* fall through to fetch */
  }
  void demoSignal("closing", ticket)
}

type ChannelMessage =
  | { type: "who"; id: string }
  | { type: "here"; id: string; ticket: SandboxTicket }

/**
 * Ask the other demo tabs whether one of them owns this copy. Resolves with
 * the owner's ticket, or null after a short silence.
 */
export const askOwnerTab = (id: string, waitMs = 700): Promise<SandboxTicket | null> =>
  new Promise((resolve) => {
    if (typeof BroadcastChannel === "undefined") {
      resolve(null)
      return
    }
    const channel = new BroadcastChannel(CHANNEL)
    const timer = window.setTimeout(() => {
      channel.close()
      resolve(null)
    }, waitMs)
    channel.onmessage = (event: MessageEvent<ChannelMessage>) => {
      if (event.data?.type === "here" && event.data.id === id) {
        window.clearTimeout(timer)
        channel.close()
        resolve(event.data.ticket)
      }
    }
    channel.postMessage({ type: "who", id } satisfies ChannelMessage)
  })

/** Answer other tabs asking about the copy this tab owns. Returns the unsubscribe. */
export const answerOtherTabs = (): (() => void) => {
  if (typeof BroadcastChannel === "undefined") return () => undefined
  const channel = new BroadcastChannel(CHANNEL)
  channel.onmessage = (event: MessageEvent<ChannelMessage>) => {
    if (event.data?.type !== "who") return
    const mine = readTicket()
    if (mine && mine.id === event.data.id) {
      channel.postMessage({ type: "here", id: mine.id, ticket: mine } satisfies ChannelMessage)
    }
  }
  return () => channel.close()
}
