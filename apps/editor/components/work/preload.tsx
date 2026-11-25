'use client'

import { useEffect } from 'react'

/** Fetches the editor while the person is still choosing, so opening a project is quick. */
export function Preload() {
  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
    if (connection?.saveData) return
    const load = () => void import('../scene-loader').catch(() => {})
    const id = window.setTimeout(load, 1800)
    return () => window.clearTimeout(id)
  }, [])
  return null
}
