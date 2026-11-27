'use client'

import type { SceneGraphLike } from '@kitchen/quote'
import { useScene } from '@pascal-app/core'
import { useEffect, useRef, useState } from 'react'
import { quoteChanged, quoteReads } from '@/lib/quote-nodes'

/** Follows the scene once the pointer rests: a drag fires dozens of updates a second. */
export function useSettledNodes(delay = 350) {
  const nodes = useScene((state) => state.nodes)
  const [settled, setSettled] = useState(nodes)
  useEffect(() => {
    const id = setTimeout(() => setSettled(nodes), delay)
    return () => clearTimeout(id)
  }, [nodes, delay])
  return settled as unknown as SceneGraphLike['nodes']
}

/**
 * The settled scene, handed out anew only when something a quote reads has changed. Moving a sofa
 * or drawing a wall keeps the same object, so the price is not worked out again, unless the quote
 * prices the builders' work (`works`), which is counted from the walls and the furniture too.
 */
export function useQuoteNodes(works = false) {
  const settled = useSettledNodes()
  const kept = useRef({ nodes: settled, reads: quoteReads(settled, works), works })
  if (kept.current.nodes !== settled || kept.current.works !== works) {
    const reads = quoteReads(settled, works)
    if (kept.current.works !== works) kept.current = { nodes: settled, reads, works }
    else if (quoteChanged(kept.current.reads, reads))
      kept.current = { nodes: settled, reads, works }
  }
  return kept.current.nodes
}
