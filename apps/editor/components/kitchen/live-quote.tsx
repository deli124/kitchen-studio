'use client'

import { buildQuote, type Quote, type SceneGraphLike } from '@kitchen/quote'
import { createContext, type ReactNode, useContext, useMemo } from 'react'
import { useKitchenData } from './use-kitchen-data'
import { useQuoteNodes } from './use-settled-nodes'

type LiveQuote = ReturnType<typeof useKitchenData> & {
  nodes: SceneGraphLike['nodes']
  quote: Quote | null
  error: string | null
}

const LiveQuoteContext = createContext<LiveQuote | null>(null)

/** One price for the open project, shared by the top bar and the quote panel. */
export function LiveQuoteProvider({
  projectId,
  children,
}: {
  projectId: string
  children: ReactNode
}) {
  const data = useKitchenData(projectId)
  const nodes = useQuoteNodes()
  const { book, options } = data
  const result = useMemo<{ quote: Quote | null; error: string | null }>(() => {
    if (!book || !options) return { quote: null, error: null }
    try {
      return { quote: buildQuote({ nodes }, book, options), error: null }
    } catch (error) {
      console.error('[quote]', error)
      return { quote: null, error: error instanceof Error ? error.message : String(error) }
    }
  }, [nodes, book, options])
  const value = useMemo(() => ({ ...data, nodes, ...result }), [data, nodes, result])
  return <LiveQuoteContext.Provider value={value}>{children}</LiveQuoteContext.Provider>
}

export function useLiveQuote(): LiveQuote {
  const value = useContext(LiveQuoteContext)
  if (!value) throw new Error('useLiveQuote needs a LiveQuoteProvider above it')
  return value
}
