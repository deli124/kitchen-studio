import type { SceneGraphLike, SceneNode } from '@kitchen/quote'

type Nodes = SceneGraphLike['nodes']

/**
 * The nodes a quote is read from: cabinets, the rooms they are counted in, and everything above
 * them that can hide or move them. Walls, furniture and the saved camera are not among them.
 */
export function quoteReads(nodes: Nodes): SceneNode[] {
  const seen = new Set<SceneNode>()
  for (const node of Object.values(nodes)) {
    if (node.type === 'zone') seen.add(node)
    if (node.type !== 'cabinet' && node.type !== 'cabinet-module') continue
    for (
      let n: SceneNode | undefined = node;
      n && !seen.has(n);
      n = n.parentId ? nodes[n.parentId] : undefined
    )
      seen.add(n)
  }
  return [...seen]
}

/** True when a new price is due: the scene keeps a node's object until that node changes. */
export function quoteChanged(before: readonly SceneNode[], after: readonly SceneNode[]): boolean {
  return before.length !== after.length || before.some((node, i) => node !== after[i])
}
