/**
 * The level walls traced from a plan are put on: the selected one while it is a level of this
 * scene, otherwise the scene's lowest. The selection lives apart from the scene and can be left
 * naming a level of a scene that was replaced (seen when the editor remounted under it); walls hung
 * there belong to no level, and the rooms, which are looked for level by level, never come.
 * Nothing selected stays nothing: the site, not a level, is being looked at.
 */
export function planLevel(
  nodes: Readonly<Record<string, { type: string; level?: number } | undefined>>,
  selected: string | null | undefined,
): string | null {
  if (!selected) return null
  if (nodes[selected]?.type === 'level') return selected
  let lowest: { id: string; level: number } | null = null
  for (const [id, node] of Object.entries(nodes))
    if (node?.type === 'level' && (lowest === null || (node.level ?? 0) < lowest.level))
      lowest = { id, level: node.level ?? 0 }
  return lowest?.id ?? null
}
