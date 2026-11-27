'use client'

import { buildQuote, type Quote, type SceneGraphLike, type SurfacePrice } from '@kitchen/quote'
import { createContext, type ReactNode, useContext, useMemo } from 'react'
import { surfacePrices } from '@/lib/surface-prices'
import { useSupplierCatalog } from '../market/supplier-catalog'
import { useKitchenData } from './use-kitchen-data'
import { useQuoteNodes } from './use-settled-nodes'

type LiveQuote = ReturnType<typeof useKitchenData> & {
  nodes: SceneGraphLike['nodes']
  /** The priced things floors and walls may be laid with: the shop's own and the suppliers'. */
  surfaces: SurfacePrice[]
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
  const { book, options } = data
  const nodes = useQuoteNodes(options?.works.enabled === true)
  const products = useSupplierCatalog()
  const surfaces = useMemo(() => surfacePrices(products), [products])
  const result = useMemo<{ quote: Quote | null; error: string | null }>(() => {
    if (!book || !options) return { quote: null, error: null }
    try {
      return { quote: buildQuote({ nodes }, book, options, undefined, surfaces), error: null }
    } catch (error) {
      console.error('[quote]', error)
      return { quote: null, error: error instanceof Error ? error.message : String(error) }
    }
  }, [nodes, book, options, surfaces])
  const value = useMemo(
    () => ({ ...data, nodes, surfaces, ...result }),
    [data, nodes, surfaces, result],
  )
  return <LiveQuoteContext.Provider value={value}>{children}</LiveQuoteContext.Provider>
}

export function useLiveQuote(): LiveQuote {
  const value = useContext(LiveQuoteContext)
  if (!value) throw new Error('useLiveQuote needs a LiveQuoteProvider above it')
  return value
}
