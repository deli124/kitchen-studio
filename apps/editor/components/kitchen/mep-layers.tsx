'use client'

// The power and water points, circuits and pipes over the plan (2D) and in the rooms (3D), while
// the "power and water" page is open. Points, the panel and the riser are dragged in either view;
// with an "add" kind chosen, a click on the plan or the floor puts one there. Every drop is one
// undo step (see `mep.tsx`).
import { sceneRegistry } from '@pascal-app/core'
import { useFloorplanRender } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { type ThreeEvent, useFrame, useThree } from '@react-three/fiber'
import { type PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from 'react'
import {
  BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  type Group,
  Plane,
  SphereGeometry,
  Vector3,
} from 'three'
import { LineBasicNodeMaterial, MeshBasicNodeMaterial } from 'three/webgpu'
import {
  addMep,
  type MepPlan,
  type MepTarget,
  moveMep,
  setMepUi,
  targetAt,
  useMepPlan,
  useMepUi,
} from './mep'
import { CIRCUIT_COLOUR, PIPE_COLOUR } from './mep-colours'

type Spot = {
  target: MepTarget
  /** Metres in the level's plan. */
  at: [number, number]
  /** Metres above the floor, for the 3D view. */
  height: number
  colour: string
  shape: 'dot' | 'light' | 'water' | 'panel' | 'riser'
}

const POINT_COLOUR = {
  socket: '#1d5fa8',
  socketDouble: '#1d5fa8',
  power: '#b3261e',
  switch: '#b8730a',
} as const

/** Everything that can be picked, where it stands now. */
function spots(plan: MepPlan): Spot[] {
  const m = (at: readonly [number, number]): [number, number] => [at[0] / 1000, at[1] / 1000]
  const out: Spot[] = plan.site.points.flatMap((p) =>
    p.key
      ? [
          {
            target: { kind: 'point', key: p.key } as const,
            at: m(p.at),
            height: p.height / 1000,
            colour: POINT_COLOUR[p.kind],
            shape: 'dot' as const,
          },
        ]
      : [],
  )
  for (const room of plan.site.rooms)
    room.lights.forEach((at, i) => {
      const key = room.lightKeys?.[i]
      if (key)
        out.push({
          target: { kind: 'point', key },
          at: m(at),
          height: room.finished / 1000 - 0.04,
          colour: '#e0a412',
          shape: 'light',
        })
    })
  for (const tap of plan.site.water)
    out.push({
      target: { kind: 'point', key: tap.key },
      at: m(tap.at),
      height: tap.height / 1000,
      colour: '#0e8f96',
      shape: 'water',
    })
  if (plan.wiring.panel)
    out.push({
      target: { kind: 'panel' },
      at: m(plan.wiring.panel.at),
      height: 1.5,
      colour: '#e5e2dc',
      shape: 'panel',
    })
  if (plan.plumbing.riser)
    out.push({
      target: { kind: 'riser' },
      at: m(plan.plumbing.riser.at),
      height: 1.2,
      colour: '#e5e2dc',
      shape: 'riser',
    })
  return out
}

const same = (a: MepTarget | null, b: MepTarget) =>
  !!a && a.kind === b.kind && (a.kind !== 'point' || (b.kind === 'point' && a.key === b.key))
const label = (t: MepTarget) => (t.kind === 'point' ? t.key : t.kind)

type Drag = { target: MepTarget; at: [number, number]; moved: boolean; x: number; y: number }

/** Drop or click: a drag of more than a few pixels moves, anything less picks. */
function finish(drag: Drag) {
  if (drag.moved) moveMep(drag.target, drag.at)
  setMepUi({ selected: drag.target })
  // The editor's own click after this pointer-up must not take the selection elsewhere.
  requestAnimationFrame(() => useViewer.getState().setInputDragging(false))
}

// ── 2D: inside the plan's SVG, in the level's metres (y down is +z). ──

export function MepPlan2D() {
  const { on, adding, selected } = useMepUi()
  const plan = useMepPlan()
  const px = useFloorplanRender()?.unitsPerPixel ?? 0.01
  const root = useRef<SVGGElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const all = useMemo(() => (plan ? spots(plan) : []), [plan])
  if (!(on && plan)) return null
  const toPlan = (event: { clientX: number; clientY: number }): [number, number] | null => {
    const matrix = root.current?.getScreenCTM()
    if (!matrix) return null
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return [p.x, p.y]
  }
  const { min, max } = plan.site.floor
  const down = (spot: Spot) => (event: ReactPointerEvent<SVGElement>) => {
    if (event.button !== 0 || adding) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    useViewer.getState().setInputDragging(true)
    setDrag({ target: spot.target, at: spot.at, moved: false, x: event.clientX, y: event.clientY })
  }
  const move = (event: ReactPointerEvent<SVGElement>) => {
    if (!drag) return
    const at = toPlan(event)
    if (!at) return
    const moved = drag.moved || Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 3
    setDrag({ ...drag, at, moved })
  }
  const up = (event: ReactPointerEvent<SVGElement>) => {
    if (!drag) return
    event.stopPropagation()
    finish(drag)
    setDrag(null)
  }
  const r = 5 * px
  const line = (path: readonly [number, number][]) =>
    path.map(([x, y]) => `${x / 1000},${y / 1000}`).join(' ')
  return (
    <g data-testid="mep-2d" ref={root}>
      {plan.wiring.circuits.map((circuit) => (
        <polyline
          key={circuit.id}
          points={line(circuit.path)}
          style={{
            fill: 'none',
            pointerEvents: 'none',
            stroke: CIRCUIT_COLOUR[circuit.kind],
            strokeDasharray: circuit.kind === 'light' ? '6 4' : undefined,
            strokeOpacity: 0.85,
            strokeWidth: 1.5,
          }}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {plan.plumbing.runs.map((run) => (
        <polyline
          key={run.id}
          points={line(run.path)}
          style={{
            fill: 'none',
            pointerEvents: 'none',
            stroke: PIPE_COLOUR[run.kind],
            strokeDasharray: run.kind === 'drain' ? '7 4' : undefined,
            strokeWidth: run.kind === 'drain' ? 2.2 : 1.6,
          }}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {all.map((spot) => {
        const dragged = drag && same(drag.target, spot.target)
        const [x, y] = dragged ? drag.at : spot.at
        const picked = same(selected, spot.target)
        const common = {
          'data-mep': label(spot.target),
          onClick: (event: React.MouseEvent) => event.stopPropagation(),
          onPointerDown: down(spot),
          onPointerMove: move,
          onPointerUp: up,
          style: {
            cursor: 'grab',
            fill: spot.shape === 'panel' || spot.shape === 'riser' ? '#1c1a17' : spot.colour,
            pointerEvents: 'all' as const,
            stroke: picked ? '#fbbf24' : '#fff',
            strokeWidth: picked ? 2.5 : 1,
          },
          vectorEffect: 'non-scaling-stroke' as const,
        }
        if (spot.shape === 'panel' || spot.shape === 'water')
          return (
            <rect
              {...common}
              height={(spot.shape === 'panel' ? 2.2 : 1.6) * r}
              key={label(spot.target)}
              width={(spot.shape === 'panel' ? 3.2 : 1.6) * r}
              x={x - (spot.shape === 'panel' ? 1.6 : 0.8) * r}
              y={y - (spot.shape === 'panel' ? 1.1 : 0.8) * r}
            />
          )
        return (
          <circle
            {...common}
            cx={x}
            cy={y}
            key={label(spot.target)}
            r={spot.shape === 'riser' ? 1.4 * r : spot.shape === 'light' ? 1.1 * r : r}
          />
        )
      })}
      {adding && (
        <rect
          data-testid="mep-2d-add"
          height={(max[1] - min[1]) / 1000 + 2}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.preventDefault()
            event.stopPropagation()
            const at = toPlan(event)
            if (at) addMep(adding, at)
            setMepUi({ adding: null })
          }}
          style={{ cursor: 'crosshair', fill: 'transparent', pointerEvents: 'all' }}
          width={(max[0] - min[0]) / 1000 + 2}
          x={min[0] / 1000 - 1}
          y={min[1] / 1000 - 1}
        />
      )}
    </g>
  )
}

// ── 3D: in the level's frame, the points at their heights and the lines on the floor. ──

const SPHERE = new SphereGeometry(1, 16, 12)
const RISER = new CylinderGeometry(0.05, 0.05, 2.4, 12)
const materials = new Map<string, MeshBasicNodeMaterial>()
const meshMaterial = (colour: string) => {
  let material = materials.get(colour)
  if (!material) {
    material = new MeshBasicNodeMaterial({ color: colour, depthTest: false, transparent: true })
    materials.set(colour, material)
  }
  return material
}
const CATCH = new MeshBasicNodeMaterial({ transparent: true, opacity: 0, depthWrite: false })

function Lines({ paths, colour, y }: { paths: [number, number][][]; colour: string; y: number }) {
  const geometry = useMemo(() => {
    const points = paths.flatMap((path) =>
      path.slice(1).flatMap((to, i) => {
        const from = path[i]!
        return [from[0] / 1000, y, from[1] / 1000, to[0] / 1000, y, to[1] / 1000]
      }),
    )
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(points, 3))
    return g
  }, [paths, y])
  const material = useMemo(
    () => new LineBasicNodeMaterial({ color: colour, depthTest: false, transparent: true }),
    [colour],
  )
  return <lineSegments geometry={geometry} material={material} renderOrder={996} />
}

export function MepPlan3D() {
  const { on, adding, selected } = useMepUi()
  const plan = useMepPlan()
  const root = useRef<Group>(null)
  const levelId = useViewer((state) => state.selection.levelId)
  const [drag, setDrag] = useState<Drag | null>(null)
  const plane = useRef(new Plane())
  useFrame(() => {
    const level = levelId ? sceneRegistry.nodes.get(levelId) : null
    if (!root.current) return
    root.current.visible = !!level
    if (level) {
      level.updateWorldMatrix(true, false)
      root.current.matrix.copy(level.matrixWorld)
    }
  })
  const all = useMemo(() => (plan ? spots(plan) : []), [plan])
  const byColour = useMemo(() => {
    if (!plan) return []
    const groups = new Map<string, [number, number][][]>()
    for (const c of plan.wiring.circuits) {
      const colour = CIRCUIT_COLOUR[c.kind]
      groups.set(colour, [...(groups.get(colour) ?? []), c.path])
    }
    return [...groups.entries()]
  }, [plan])
  const pipes = useMemo(() => {
    if (!plan) return []
    return (['cold', 'hot', 'drain'] as const).map(
      (kind) =>
        [kind, plan.plumbing.runs.filter((r) => r.kind === kind).map((r) => r.path)] as const,
    )
  }, [plan])
  useMepProbe(plan, root)
  if (!(on && plan) || typeof document === 'undefined') return null
  /** The level-plan point the pointer's ray meets at a height above the floor. */
  const onPlane = (event: ThreeEvent<PointerEvent>, height: number): [number, number] | null => {
    const group = root.current
    if (!group) return null
    group.updateWorldMatrix(true, false)
    const origin = new Vector3(0, height, 0).applyMatrix4(group.matrixWorld)
    const up = new Vector3(0, 1, 0).transformDirection(group.matrixWorld)
    plane.current.setFromNormalAndCoplanarPoint(up, origin)
    const hit = event.ray.intersectPlane(plane.current, new Vector3())
    if (!hit) return null
    const local = group.worldToLocal(hit)
    return [local.x, local.z]
  }
  const { min, max } = plan.site.floor
  return (
    <group matrixAutoUpdate={false} ref={root}>
      {byColour.map(([colour, paths]) => (
        <Lines colour={colour} key={colour} paths={paths} y={0.03} />
      ))}
      {pipes.map(([kind, paths]) => (
        <Lines colour={PIPE_COLOUR[kind]} key={kind} paths={paths} y={0.06} />
      ))}
      {all.map((spot) => {
        const dragged = drag && same(drag.target, spot.target)
        const [x, z] = dragged ? drag.at : spot.at
        const picked = same(selected, spot.target)
        const handlers = {
          onPointerDown: (event: ThreeEvent<PointerEvent>) => {
            if (event.button !== 0 || adding) return
            event.stopPropagation()
            ;(event.target as unknown as Element).setPointerCapture?.(event.pointerId)
            useViewer.getState().setInputDragging(true)
            setDrag({
              target: spot.target,
              at: spot.at,
              moved: false,
              x: event.nativeEvent.clientX,
              y: event.nativeEvent.clientY,
            })
          },
          onPointerMove: (event: ThreeEvent<PointerEvent>) => {
            if (!(drag && same(drag.target, spot.target))) return
            event.stopPropagation()
            const at = onPlane(event, spot.height)
            if (!at) return
            const moved =
              drag.moved ||
              Math.hypot(event.nativeEvent.clientX - drag.x, event.nativeEvent.clientY - drag.y) > 3
            setDrag({ ...drag, at, moved })
          },
          onPointerUp: (event: ThreeEvent<PointerEvent>) => {
            if (!(drag && same(drag.target, spot.target))) return
            event.stopPropagation()
            ;(event.target as unknown as Element).releasePointerCapture?.(event.pointerId)
            finish(drag)
            setDrag(null)
          },
          onClick: (event: ThreeEvent<MouseEvent>) => event.stopPropagation(),
        }
        if (spot.shape === 'riser')
          return (
            <mesh
              geometry={RISER}
              key={label(spot.target)}
              material={meshMaterial(picked ? '#fbbf24' : '#3f3a33')}
              position={[x, 1.2, z]}
              renderOrder={998}
              {...handlers}
            />
          )
        const size = spot.shape === 'panel' ? 0.14 : spot.shape === 'light' ? 0.07 : 0.055
        return (
          <mesh
            geometry={SPHERE}
            key={label(spot.target)}
            material={meshMaterial(
              picked ? '#fbbf24' : spot.shape === 'panel' ? '#3f3a33' : spot.colour,
            )}
            position={[x, spot.height, z]}
            renderOrder={998}
            scale={size}
            {...handlers}
          />
        )
      })}
      {adding && (
        <mesh
          material={CATCH}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.stopPropagation()
            const at = onPlane(event, 0)
            if (at) addMep(adding, at)
            setMepUi({ adding: null })
          }}
          position={[(min[0] + max[0]) / 2000, 0.01, (min[1] + max[1]) / 2000]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[(max[0] - min[0]) / 1000 + 4, (max[1] - min[1]) / 1000 + 4]} />
        </mesh>
      )}
    </group>
  )
}

/**
 * Only in a browser driven by a test (navigator.webdriver): the plan's counts, and where a point of
 * the level's plan is on the screen, so the scenarios can drag, add and check.
 */
function useMepProbe(plan: MepPlan | null, root: React.RefObject<Group | null>) {
  const { camera, gl } = useThree()
  useEffect(() => {
    if (!navigator.webdriver) return
    const probe = window as unknown as Record<string, unknown>
    probe.__ksMep = () =>
      plan && {
        points: plan.site.points.map((p) => ({ key: p.key, kind: p.kind, at: p.at })),
        lights: plan.site.lights,
        water: plan.site.water.map((p) => ({ key: p.key, fixture: p.fixture, at: p.at })),
        circuits: plan.wiring.circuits.length,
        pipes: plan.plumbing.runs.length,
        panel: plan.wiring.panel?.at ?? null,
        riser: plan.plumbing.riser?.at ?? null,
      }
    probe.__ksMepAt = (target: MepTarget) => (plan ? targetAt(plan, target) : null)
    probe.__ksMepScreen = (x: number, y: number, z: number) => {
      const group = root.current
      if (!group) return null
      group.updateWorldMatrix(true, false)
      const p = new Vector3(x, y, z).applyMatrix4(group.matrixWorld).project(camera)
      const rect = gl.domElement.getBoundingClientRect()
      return [rect.left + ((p.x + 1) / 2) * rect.width, rect.top + ((1 - p.y) / 2) * rect.height]
    }
    return () => {
      delete probe.__ksMep
      delete probe.__ksMepAt
      delete probe.__ksMepScreen
    }
  }, [plan, camera, gl, root])
}
