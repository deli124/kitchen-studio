'use client'

import {
  crossesWall,
  outsideRooms,
  type PlanRoom,
  type PlanWall,
  type WallGap,
  wallGaps,
  wallSnap,
} from '@kitchen/quote'
import type { MessageKey } from '@kitchen/quote/messages'
// While a piece of furniture is placed or moved: it slides onto a wall it comes close to, it may
// not go into a wall, the distance from each of its sides to the wall that side faces is drawn on
// the floor in millimetres, and a refused spot says why in one sentence.
import {
  type AnyNode,
  type ItemNode,
  sceneRegistry,
  useScene,
  type WallNode,
  type ZoneNode,
} from '@pascal-app/core'
import {
  type FloorFootprint,
  type FloorPlacementVerdict,
  LocalizedHtml,
  setFloorPlacementAdvisor,
} from '@pascal-app/editor'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { Box3, BufferGeometry, Float32BufferAttribute, type Group, Vector3 } from 'three'
import { LineBasicNodeMaterial } from 'three/webgpu'

type Guide = { footprint: FloorFootprint; gaps: WallGap[]; verdict: FloorPlacementVerdict }

let guide: Guide | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function publish(next: Guide | null) {
  guide = next
  for (const listener of listeners) listener()
}

const ownLevel = (nodes: Record<string, AnyNode>, node: AnyNode) => {
  let owner: AnyNode | undefined = node
  for (let hops = 0; owner && owner.type !== 'level' && hops < 16; hops++)
    owner = owner.parentId ? nodes[owner.parentId] : undefined
  return owner?.id
}

// The rooms of a level (hidden ones too: hidden is not gone), found once per version of the scene.
const roomsCache = new WeakMap<object, Map<string, PlanRoom[]>>()
export function levelRooms(levelId: string): PlanRoom[] {
  const nodes = useScene.getState().nodes as Record<string, AnyNode>
  let byLevel = roomsCache.get(nodes)
  if (!byLevel) {
    byLevel = new Map()
    roomsCache.set(nodes, byLevel)
  }
  const cached = byLevel.get(levelId)
  if (cached) return cached
  const rooms = Object.values(nodes)
    .filter((node): node is ZoneNode => node.type === 'zone')
    .filter((zone) => zone.polygon.length >= 3 && ownLevel(nodes, zone) === levelId)
    .map((zone) => ({ polygon: zone.polygon, holes: zone.holes }))
  byLevel.set(levelId, rooms)
  return rooms
}

/** Curtains hang soft against the wall: a sofa may stand in front of them. */
const soft = (node: AnyNode | undefined) =>
  node?.type === 'item' &&
  /curtain/i.test(
    `${(node as ItemNode).asset.id} ${(node as ItemNode).asset.tags?.join(' ') ?? ''}`,
  )

// The walls of a level, found once per version of the scene.
const wallsCache = new WeakMap<object, Map<string, PlanWall[]>>()
export function levelWalls(levelId: string): PlanWall[] {
  const nodes = useScene.getState().nodes as Record<string, AnyNode>
  let byLevel = wallsCache.get(nodes)
  if (!byLevel) {
    byLevel = new Map()
    wallsCache.set(nodes, byLevel)
  }
  const cached = byLevel.get(levelId)
  if (cached) return cached
  const walls: PlanWall[] = []
  for (const node of Object.values(nodes)) {
    if (node.type !== 'wall' || ownLevel(nodes, node) !== levelId) continue
    const wall = node as WallNode
    walls.push({
      start: wall.start,
      end: wall.end,
      thickness: wall.thickness,
      justification: wall.justification,
      curveOffset: wall.curveOffset,
    })
  }
  byLevel.set(levelId, walls)
  return walls
}

const plan = (f: FloorFootprint) => ({
  x: f.x,
  z: f.z,
  width: f.width,
  depth: f.depth,
  rotationY: f.rotationY,
})

/** Hands the editor our wall rules for floor furniture; returns the function that takes them back. */
export function installPlacementGuide(): () => void {
  const remove = setFloorPlacementAdvisor({
    snap: (f) => wallSnap(plan(f), levelWalls(f.levelId)),
    allow: (f, conflicts) => {
      const nodes = useScene.getState().nodes as Record<string, AnyNode>
      return soft(nodes[f.itemId]) || conflicts.every((id) => soft(nodes[id]))
    },
    block: (f) =>
      crossesWall(plan(f), levelWalls(f.levelId))
        ? 'wall'
        : outsideRooms(plan(f), levelRooms(f.levelId))
          ? 'outside'
          : null,
    report: (footprint, verdict) =>
      publish(
        footprint && verdict
          ? { footprint, verdict, gaps: wallGaps(plan(footprint), levelWalls(footprint.levelId)) }
          : null,
      ),
  })
  return () => {
    remove()
    publish(null)
  }
}

export function usePlacementGuide(): Guide | null {
  return useSyncExternalStore(
    subscribe,
    () => guide,
    () => null,
  )
}

const REASON: Record<string, MessageKey> = {
  wall: 'pg_wall',
  overlap: 'pg_overlap',
  outside: 'pg_outside',
}
/** Below this a side is touching its wall: no number. */
const TOUCHING = 0.005
const FLOOR = 0.03

const LABEL: React.CSSProperties = {
  background: 'rgba(15, 23, 42, 0.88)',
  borderRadius: 999,
  color: '#f8fafc',
  fontSize: 11,
  fontWeight: 600,
  fontVariantNumeric: 'tabular-nums',
  lineHeight: 1,
  padding: '4px 7px',
  pointerEvents: 'none',
  whiteSpace: 'nowrap',
}

/** Inside the 3D view (the editor's scene slot): the distances and the reason, in the level's frame. */
export function PlacementGuide3D({ t }: { t: (key: MessageKey) => string }) {
  const current = usePlacementGuide()
  const root = useRef<Group>(null)
  const levelId = current?.footprint.levelId ?? null
  useFrame(() => {
    const level = levelId ? sceneRegistry.nodes.get(levelId) : null
    if (!root.current) return
    root.current.visible = !!level
    if (level) {
      level.updateWorldMatrix(true, false)
      root.current.matrix.copy(level.matrixWorld)
    }
  })
  const shown = useMemo(
    () => (current?.gaps ?? []).filter((g) => g.gap >= TOUCHING),
    [current?.gaps],
  )
  const geometry = useMemo(() => {
    const points = shown.flatMap((g) => [g.from[0], FLOOR, g.from[1], g.to[0], FLOOR, g.to[1]])
    const lines = new BufferGeometry()
    lines.setAttribute('position', new Float32BufferAttribute(points, 3))
    return lines
  }, [shown])
  const material = useMemo(
    () => new LineBasicNodeMaterial({ color: 0x38_bd_f8, depthTest: false, transparent: true }),
    [],
  )
  if (!current || typeof document === 'undefined') return null
  const { footprint, verdict } = current
  const reason = verdict.placeable
    ? null
    : t(REASON[verdict.reason ?? ''] ?? ('pg_surface' satisfies MessageKey))
  return (
    <group matrixAutoUpdate={false} ref={root}>
      <lineSegments geometry={geometry} material={material} renderOrder={997} />
      {shown.map((g) => (
        <LocalizedHtml
          center
          key={g.side}
          position={[(g.from[0] + g.to[0]) / 2, FLOOR, (g.from[1] + g.to[1]) / 2]}
          style={{ pointerEvents: 'none' }}
        >
          <div data-testid="wall-gap" style={LABEL}>
            {Math.round(g.gap * 1000)}
          </div>
        </LocalizedHtml>
      ))}
      {reason && (
        <LocalizedHtml
          center
          position={[footprint.x, 1.3, footprint.z]}
          style={{ pointerEvents: 'none' }}
        >
          <div
            data-testid="placement-reason"
            style={{
              ...LABEL,
              background: 'rgba(185, 28, 28, 0.92)',
              fontSize: 12,
              padding: '6px 10px',
            }}
          >
            {reason}
          </div>
        </LocalizedHtml>
      )}
    </group>
  )
}

/**
 * Only in a browser driven by a test (navigator.webdriver): where a node is on the screen, and the
 * scene and selection, so the browser scenarios can point at a piece of furniture in the 3D view.
 */
export function ScreenProbe() {
  const { camera, gl } = useThree()
  useEffect(() => {
    if (!navigator.webdriver) return
    const probe = window as unknown as Record<string, unknown>
    const box = new Box3()
    const centre = new Vector3()
    probe.__ksScreen = (id: string) => {
      const object = sceneRegistry.nodes.get(id)
      if (!object) return null
      box.setFromObject(object).getCenter(centre).project(camera)
      const rect = gl.domElement.getBoundingClientRect()
      return [
        rect.left + ((centre.x + 1) / 2) * rect.width,
        rect.top + ((1 - centre.y) / 2) * rect.height,
      ]
    }
    probe.__ksNodes = () => useScene.getState().nodes
    probe.__ksGuide = () => guide
    return () => {
      delete probe.__ksScreen
      delete probe.__ksNodes
      delete probe.__ksGuide
    }
  }, [camera, gl])
  return null
}
