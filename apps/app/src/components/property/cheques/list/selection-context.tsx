"use client"

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react"

/**
 * THE SELECTION SEAM (§8.2 bulk actions).
 *
 * The list rows own a checkbox each and a select-all sits in the header; both
 * write into this store. The bulk-actions engine (a separate agent) is its
 * consumer: it mounts a toolbar, calls `useChequeSelection()`, reads `selected`
 * to know which cheques and in what state, acts on them, then calls `clear()`.
 *
 * Selection carries the minimum a bulk action needs to decide what it may do
 * WITHOUT re-fetching: the id, the current status (a bulk "mark deposited" only
 * applies to pending cheques), and the amount (so the toolbar can show a running
 * total, e.g. "20 cheques · 8,400 OMR"). Nothing else, so the store stays cheap
 * to hold for a full page of rows.
 *
 * This module is deliberately self-contained and side-effect free: it holds
 * state and exposes operations, and knows nothing about server actions. The
 * bulk agent supplies those.
 */

export type SelectableCheque = {
  id: string
  status: string
  amountBaisa: number
}

export type ChequeSelection = {
  /** id → summary, insertion-ordered. */
  selected: ReadonlyMap<string, SelectableCheque>
  count: number
  isSelected: (id: string) => boolean
  toggle: (cheque: SelectableCheque) => void
  /** Selects the given cheques if any is unselected, otherwise clears them: the
   *  header select-all is a single toggle over the current page. */
  toggleAll: (cheques: SelectableCheque[]) => void
  /** True when every id in the list is currently selected (drives select-all state). */
  allSelected: (ids: string[]) => boolean
  clear: () => void
}

const ChequeSelectionContext = createContext<ChequeSelection | null>(null)

export const ChequeSelectionProvider = ({ children }: { children: ReactNode }) => {
  const [selected, setSelected] = useState<Map<string, SelectableCheque>>(new Map())

  const toggle = useCallback((cheque: SelectableCheque) => {
    setSelected((prev) => {
      const next = new Map(prev)
      if (next.has(cheque.id)) next.delete(cheque.id)
      else next.set(cheque.id, cheque)
      return next
    })
  }, [])

  const toggleAll = useCallback((cheques: SelectableCheque[]) => {
    setSelected((prev) => {
      const everyOn = cheques.length > 0 && cheques.every((c) => prev.has(c.id))
      const next = new Map(prev)
      if (everyOn) {
        for (const c of cheques) next.delete(c.id)
      } else {
        for (const c of cheques) next.set(c.id, c)
      }
      return next
    })
  }, [])

  const clear = useCallback(() => setSelected(new Map()), [])

  const value = useMemo<ChequeSelection>(
    () => ({
      selected,
      count: selected.size,
      isSelected: (id) => selected.has(id),
      toggle,
      toggleAll,
      allSelected: (ids) => ids.length > 0 && ids.every((id) => selected.has(id)),
      clear,
    }),
    [selected, toggle, toggleAll, clear]
  )

  return (
    <ChequeSelectionContext.Provider value={value}>
      {children}
    </ChequeSelectionContext.Provider>
  )
}

/**
 * The consumer hook, for the rows, the select-all, the selection bar, and the
 * bulk-actions toolbar the next agent adds. Throws if used outside the provider
 * so a misplaced toolbar fails loudly in development rather than silently
 * holding a dead selection.
 */
export const useChequeSelection = (): ChequeSelection => {
  const ctx = useContext(ChequeSelectionContext)
  if (!ctx) {
    throw new Error("useChequeSelection must be used within a ChequeSelectionProvider")
  }
  return ctx
}
