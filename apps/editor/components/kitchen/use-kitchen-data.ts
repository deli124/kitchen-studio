'use client'

import type { PriceBook, ProjectOptions } from '@kitchen/quote'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  return (await response.json()) as T
}

/** Prices plus this project's choices; edits are saved after a short pause. */
export function useKitchenData(projectId: string) {
  const [book, setBook] = useState<PriceBook | null>(null)
  const [options, setOptionsState] = useState<ProjectOptions | null>(null)
  const [hiddenFinishes, setHiddenFinishes] = useState<string[]>([])
  const [failed, setFailed] = useState(false)
  const pending = useRef<ProjectOptions | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let live = true
    const load = () =>
      Promise.all([
        getJson<PriceBook>('/api/kitchen/prices'),
        pending.current ?? getJson<ProjectOptions>(`/api/kitchen/options/${projectId}`),
        getJson<{ hidden: string[] }>('/api/kitchen/finishes'),
      ])
        .then(([nextBook, nextOptions, finishes]) => {
          if (!live) return
          setHiddenFinishes(finishes.hidden)
          setBook(nextBook)
          setOptionsState(pending.current ?? nextOptions)
        })
        .catch(() => live && setFailed(true))
    void load()
    // Prices may have been edited in another tab.
    window.addEventListener('focus', load)
    return () => {
      live = false
      window.removeEventListener('focus', load)
    }
  }, [projectId])

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const value = pending.current
    if (!value) return true
    try {
      const response = await fetch(`/api/kitchen/options/${projectId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(value),
        keepalive: true,
      })
      if (!response.ok) throw new Error(String(response.status))
      if (pending.current === value) pending.current = null
      setFailed(false)
      return true
    } catch {
      setFailed(true)
      return false
    }
  }, [projectId])

  const setOptions = useCallback(
    (next: ProjectOptions) => {
      setOptionsState(next)
      pending.current = next
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush(), 600)
    },
    [flush],
  )

  const setOrder = useCallback(
    async (patch: Partial<ProjectOptions['order']>) => {
      setOptionsState((o) => {
        if (!o) return o
        const order = { ...o.order, ...patch }
        if (patch.payments) order.paid = patch.payments.reduce((sum, p) => sum + p.amount, 0)
        return { ...o, order }
      })
      try {
        const response = await fetch(`/api/kitchen/options/${projectId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
          keepalive: true,
        })
        if (!response.ok) throw new Error(String(response.status))
        setFailed(false)
      } catch {
        setFailed(true)
      }
    },
    [projectId],
  )

  useEffect(() => () => void flush(), [flush])

  return useMemo(
    () => ({ hiddenFinishes, book, options, setOptions, setOrder, flush, failed }),
    [hiddenFinishes, book, options, setOptions, setOrder, flush, failed],
  )
}
