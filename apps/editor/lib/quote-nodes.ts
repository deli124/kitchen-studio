import type { SceneGraphLike, SceneNode } from '@kitchen/quote'

type Nodes = SceneGraphLike['nodes']

/** What the builders' work is also counted from: walls, doors, windows, ceilings (and the blocks a
 * stepped one is made of), the furniture that takes power or water. Read only when the quote
 * includes that work. */
const BUILT = new Set(['wall', 'door', 'window', 'ceiling', 'slab', 'item', 'block'])

/**
 * The nodes a quote is read from: cabinets, the rooms they are counted in, everything above them
 * that can hide or move them, and the levels (which hold the shop's own sockets, lights and pipes).
 * Walls, furniture and the saved camera are among them only when the builders' work is priced.
 */
export function quoteReads(nodes: Nodes, works = false): SceneNode[] {
  const seen = new Set<SceneNode>()
  for (const node of Object.values(nodes)) {
    if (node.type === 'zone' || node.type === 'level' || (works && BUILT.has(node.type)))
      seen.add(node)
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
