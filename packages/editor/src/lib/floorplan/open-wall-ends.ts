import {
  formatLinearMeasurement,
  type LinearUnit,
  type OpenWallEnd,
  type PascalI18n,
  planJoinOpenWallEnd,
  runAsSingleSceneHistoryStep,
  useScene,
  type WallJoinResult,
} from '@pascal-app/core'

function joinRefusal(
  reason: Extract<WallJoinResult, { ok: false }>['reason'],
  i18n: PascalI18n,
): string {
  switch (reason) {
    case 'covered-existing-wall':
      return i18n._({
        id: 'editor.openWallEnds.refusal.covered',
        message: 'An existing wall already covers this span',
      })
    case 'segment-too-short':
      return i18n._({
        id: 'editor.openWallEnds.refusal.tooShort',
        message: 'Joining would make the wall too short',
      })
    case 'stale-end':
      return i18n._({
        id: 'editor.openWallEnds.refusal.stale',
        message: 'This wall end has changed',
      })
    case 'no-target':
      return i18n._({
        id: 'editor.openWallEnds.refusal.noTarget',
        message: 'The other wall has moved or is no longer available',
      })
    case 'attachment-outside-wall':
    case 'attachment-straddles-junction':
      return i18n._({
        id: 'editor.openWallEnds.refusal.opening',
        message: 'A door or window is in the way',
      })
  }
}

export function joinOpenWallEnd(end: OpenWallEnd, i18n: PascalI18n): string | null {
  const scene = useScene.getState()
  if (scene.readOnly)
    return i18n._({ id: 'editor.openWallEnds.readOnly', message: 'This scene is read-only' })
  const result = planJoinOpenWallEnd(scene.nodes, end)
  if (!result.ok) return joinRefusal(result.reason, i18n)
  runAsSingleSceneHistoryStep(useScene, () =>
    useScene.getState().applyNodeChanges(result.plan.changes),
  )
  return null
}

/** Stable id of one wall end, for hover / pin state. */
export function openWallEndKey(end: Pick<OpenWallEnd, 'wallId' | 'end'>): string {
  return `${end.wallId}:${end.end}`
}

/** Short distances read in the unit a person would say out loud: "4 cm", "8 mm", `1.5"`. */
export function formatOpenWallEndDistance(
  meters: number,
  unit: LinearUnit,
  i18n: PascalI18n,
): string {
  const value = Math.abs(meters)
  if (unit === 'imperial') {
    const inches = value / 0.0254
    if (inches >= 12) return formatLinearMeasurement(value, unit)
    return `${Number.parseFloat(inches.toFixed(inches < 1 ? 2 : 1))}"`
  }
  if (value >= 1) return formatLinearMeasurement(value, unit)
  if (value < 0.01)
    return i18n._({
      id: 'editor.openWallEnds.millimetres',
      message: '{value} mm',
      values: { value: Math.max(1, Math.round(value * 1000)) },
    })
  return i18n._({
    id: 'editor.openWallEnds.centimetres',
    message: '{value} cm',
    values: { value: Math.round(value * 100) },
  })
}

function candidateDistance(end: OpenWallEnd): number | null {
  if (!end.candidate) return null
  return Math.hypot(end.candidate.point[0] - end.point[0], end.candidate.point[1] - end.point[1])
}

/** What is wrong at this end, in a few words. Null when there is nothing to name. */
export function openWallEndLabel(
  end: OpenWallEnd,
  unit: LinearUnit,
  i18n: PascalI18n,
): string | null {
  const gap = end.gap ?? candidateDistance(end)
  const notJoined = () => i18n._({ id: 'editor.openWallEnds.notJoined', message: 'Not joined' })
  const distance = (meters: number) => formatOpenWallEndDistance(meters, unit, i18n)
  switch (end.reason) {
    case 'gap':
      return gap === null
        ? notJoined()
        : i18n._({
            id: 'editor.openWallEnds.gap',
            message: '{distance} gap',
            values: { distance: distance(gap) },
          })
    case 'crosses': {
      const overlap = candidateDistance(end)
      return overlap === null
        ? i18n._({ id: 'editor.openWallEnds.cross', message: 'Walls cross' })
        : i18n._({
            id: 'editor.openWallEnds.overlaps',
            message: 'Overlaps by {distance}',
            values: { distance: distance(overlap) },
          })
    }
    case 'parallel':
      return gap === null
        ? i18n._({ id: 'editor.openWallEnds.alongside', message: 'Runs alongside a wall' })
        : i18n._({
            id: 'editor.openWallEnds.parallel',
            message: 'Parallel, {distance} apart',
            values: { distance: distance(gap) },
          })
    case 'rejected':
      return notJoined()
    case 'isolated':
      return null
  }
}

/**
 * Which open ends the floor plan marks. A near miss (an end with a join
 * candidate) on a wall that bounds no room is always worth a dot — it is what
 * keeps a room from closing. While walls or rooms are being drawn, every open
 * end of a room-less wall shows, and near misses on walls that already bound a
 * room too, since that is when the person is joining things.
 */
export function visibleOpenWallEnds(
  ends: readonly OpenWallEnd[],
  roomWallIds: ReadonlySet<string>,
  drawing: boolean,
): OpenWallEnd[] {
  return ends.filter((end) => {
    const boundsRoom = roomWallIds.has(end.wallId)
    if (end.candidate) return drawing || !boundsRoom
    return drawing && !boundsRoom
  })
}

// Core looks for join targets within 0.35 m; two ends naming each other sit closer than that.
const MUTUAL_GAP_REACH = 0.5

/**
 * How well this end shows its gap when it is the one marked: an end that
 * slides along its own wall onto the join (1) beats one that stays put while
 * the other wall comes to it (0.5), which beats one that would tilt its wall.
 */
function joinAlignment(
  end: OpenWallEnd,
  wallDirection: (wallId: string) => readonly [number, number] | null,
): number {
  const direction = wallDirection(end.wallId)
  if (!(direction && end.candidate)) return 0
  const dx = end.candidate.point[0] - end.point[0]
  const dz = end.candidate.point[1] - end.point[1]
  const move = Math.hypot(dx, dz)
  const length = Math.hypot(direction[0], direction[1])
  if (move < 1e-9) return 0.5
  if (length < 1e-9) return 0
  return Math.abs(dx * direction[0] + dz * direction[1]) / (move * length)
}

/**
 * Two ends of different walls that name each other as the join target, a
 * join's reach apart, are one gap — whether core plans the join as one end
 * onto the other or both onto a squared corner. Keep the end that shows the
 * gap best (`joinAlignment`), so the floor plan and the 3D view mark it once.
 */
export function collapseMutualOpenWallEnds(
  ends: readonly OpenWallEnd[],
  wallDirection: (wallId: string) => readonly [number, number] | null,
): OpenWallEnd[] {
  const dropped = new Set<OpenWallEnd>()
  const byWall = new Map<string, OpenWallEnd[]>()
  for (const end of ends) {
    const group = byWall.get(end.wallId)
    if (group) group.push(end)
    else byWall.set(end.wallId, [end])
  }
  for (const end of ends) {
    if (dropped.has(end) || !end.candidate) continue
    const candidate = end.candidate
    const partner = byWall
      .get(candidate.wallId)
      ?.find(
        (other) =>
          other !== end &&
          !dropped.has(other) &&
          other.candidate?.wallId === end.wallId &&
          Math.hypot(other.point[0] - end.point[0], other.point[1] - end.point[1]) <=
            MUTUAL_GAP_REACH,
      )
    if (!partner) continue
    dropped.add(
      joinAlignment(partner, wallDirection) > joinAlignment(end, wallDirection) ? end : partner,
    )
  }
  return ends.filter((end) => !dropped.has(end))
}

/** "2 wall ends aren't joined — rooms can't close", or null when every end is joined. */
export function openWallEndsSummary(joinableCount: number, i18n: PascalI18n): string | null {
  if (joinableCount === 0) return null
  return i18n._({
    id: 'editor.openWallEnds.summary',
    message:
      "{count, plural, one {# wall end isn't joined — a room can't close} other {# wall ends aren't joined — rooms can't close}}",
    values: { count: joinableCount },
  })
}
