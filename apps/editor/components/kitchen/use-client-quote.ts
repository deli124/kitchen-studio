'use client'

import { buildQuote, type Quote } from '@kitchen/quote'
import { useEffect, useState } from 'react'
import type { KitchenProject } from '@/lib/kitchen-project'

/** The cabinet geometry needs a browser, so documents are computed after mount. */
export function useClientQuote(project: KitchenProject): {
  quote: Quote | null
  error: string | null
} {
  const [state, setState] = useState<{ quote: Quote | null; error: string | null }>({
    quote: null,
    error: null,
  })
  useEffect(() => {
    try {
      setState({
        quote: buildQuote(
          project.graph,
          project.book,
          project.options,
          undefined,
          project.surfaces,
        ),
        error: null,
      })
    } catch (error) {
      console.error('[quote]', error)
      setState({ quote: null, error: error instanceof Error ? error.message : String(error) })
    }
  }, [project])
  return state
}
