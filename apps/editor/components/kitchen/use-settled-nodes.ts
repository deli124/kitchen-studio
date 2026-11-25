'use client'

import type { SceneGraphLike } from '@kitchen/quote'
import { useScene } from '@pascal-app/core'
import { useEffect, useState } from 'react'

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
