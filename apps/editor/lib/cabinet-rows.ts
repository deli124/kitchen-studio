import { roomsOf, type SceneGraphLike, takeoff } from '@kitchen/quote'

export type CabinetRow = {
  /** Null when the project has a single room. */
  name: string | null
  cabinets: { id: string; label: string; width: number }[]
}

/** The cabinets a person would count, room by room, with the labels the workshop uses. */
export function cabinetRows(graph: SceneGraphLike): CabinetRow[] {
  const { modules } = takeoff(graph, { drawerSystem: 'box' })
  const rooms = roomsOf(graph)
  const several = rooms.names.length > 1
  const rows = new Map<string | null, CabinetRow>()
  for (const module of modules) {
    if (module.role === 'filler') continue
    const index = several ? rooms.byModule.get(module.id) : undefined
    const name = index === undefined ? null : (rooms.names[index] ?? null)
    const row = rows.get(name) ?? { name, cabinets: [] }
    row.cabinets.push({ id: module.id, label: module.label, width: module.width })
    rows.set(name, row)
  }
  return [...rows.values()]
}
