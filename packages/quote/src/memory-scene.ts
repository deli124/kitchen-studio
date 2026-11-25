import { type AnyNode, type AnyNodeId, createSceneApi, type SceneStoreLike } from '@pascal-app/core'

/** A scene without a screen: enough of the store for Pascal's own cabinet operations to run on. */
export function createMemoryScene() {
  const nodes: Record<AnyNodeId, AnyNode> = {}
  const rootNodeIds: AnyNodeId[] = []
  const replace = (id: AnyNodeId, data: Partial<AnyNode>) => {
    const current = nodes[id]
    if (current) nodes[id] = { ...current, ...data } as AnyNode
  }
  const childrenOf = (id: AnyNodeId) =>
    ((nodes[id] as { children?: AnyNodeId[] }).children ?? []) as AnyNodeId[]
  const createNode = (node: AnyNode, parentId?: AnyNodeId) => {
    const parent = parentId ?? (node.parentId as AnyNodeId | null)
    nodes[node.id as AnyNodeId] = { ...node, parentId: parent ?? null } as AnyNode
    if (!parent) rootNodeIds.push(node.id as AnyNodeId)
    else if (nodes[parent] && !childrenOf(parent).includes(node.id as AnyNodeId))
      replace(parent, { children: [...childrenOf(parent), node.id] } as unknown as Partial<AnyNode>)
  }
  const deleteNode = (id: AnyNodeId) => {
    const node = nodes[id]
    if (!node) return
    for (const child of childrenOf(id)) deleteNode(child)
    const parent = node.parentId as AnyNodeId | null
    if (parent && nodes[parent])
      replace(parent, {
        children: childrenOf(parent).filter((c) => c !== id),
      } as unknown as Partial<AnyNode>)
    delete nodes[id]
  }
  const state = {
    nodes,
    installedPlugins: [],
    rootNodeIds,
    dirtyNodes: new Set<AnyNodeId>(),
    createNode,
    createNodes: (ops: { node: AnyNode; parentId?: AnyNodeId }[]) => {
      for (const op of ops) createNode(op.node, op.parentId)
    },
    updateNode: replace,
    deleteNode,
    markDirty: () => {},
  }
  const store: SceneStoreLike = {
    getState: () => state,
    temporal: { getState: () => ({ pause: () => {}, resume: () => {} }) },
  }
  return { api: createSceneApi(store), nodes, rootNodeIds, createNode }
}
