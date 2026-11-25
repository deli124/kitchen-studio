'use client'

import { plan as floorPlan, type SceneGraphLike, type Takeoff, takeoff } from '@kitchen/quote'
import { type ReactNode, useMemo } from 'react'

const points = (list: [number, number][]) => list.map((p) => p.join(',')).join(' ')

/** What will be made, seen from above: walls, doors and windows, furniture, and the cabinets. */
export function ScenePlan({
  graph,
  bom,
  label,
  widths = false,
  className = 'max-h-[52dvh] w-full',
  children,
}: {
  graph: SceneGraphLike
  /** Passed when the caller has already taken it off, so it is not done twice. */
  bom?: Takeoff
  label: string
  /** Writes each base cabinet's width on it, and shades where wall units hang above. */
  widths?: boolean
  className?: string
  /** Drawn on top, in millimetres. */
  children?: ReactNode
}) {
  const drawn = useMemo(() => {
    const parts = bom ?? takeoff(graph, { drawerSystem: 'box' })
    return {
      floor: floorPlan(graph, parts),
      width: new Map(parts.modules.map((m) => [m.label, m.width])),
    }
  }, [graph, bom])
  const { floor, width } = drawn
  const pad = 250
  const span = Math.max(floor.max[0] - floor.min[0], floor.max[1] - floor.min[1])
  return (
    <svg
      aria-label={label}
      className={className}
      role="img"
      viewBox={`${floor.min[0] - pad} ${floor.min[1] - pad} ${floor.max[0] - floor.min[0] + pad * 2} ${floor.max[1] - floor.min[1] + pad * 2}`}
    >
      {floor.walls.map((wall) => (
        <polygon fill="#d8cfbf" key={points(wall.corners)} points={points(wall.corners)} />
      ))}
      {floor.openings.map((o) => (
        <polygon
          fill={o.kind === 'door' ? '#2a2927' : '#8fc7e0'}
          key={points(o.corners)}
          points={points(o.corners)}
        />
      ))}
      {Object.values(graph.nodes)
        .filter((n) => n.type === 'item')
        .map((n) => {
          const [w, , d] = (n.asset as { dimensions: [number, number, number] }).dimensions
          const [x, , z] = n.position as [number, number, number]
          return (
            <rect
              fill="#8b94a3"
              fillOpacity={0.28}
              height={d * 1000}
              key={n.id}
              rx={40}
              stroke="#8b94a3"
              strokeWidth={14}
              transform={`translate(${x * 1000} ${z * 1000}) rotate(${(-(n.rotation as number[])[1]! * 180) / Math.PI})`}
              width={w * 1000}
              x={-w * 500}
              y={-d * 500}
            />
          )
        })}
      {widths &&
        floor.modules
          .filter((m) => m.upper)
          .map((m) => (
            // Wall units: a pale band along the wall, so the cabinets and their widths still show.
            <polygon
              fill="#f4efe6"
              fillOpacity={0.22}
              key={`upper-${m.label}`}
              points={points(m.corners)}
              stroke="#f4efe6"
              strokeOpacity={0.45}
              strokeWidth={10}
            />
          ))}
      {floor.modules
        .filter((m) => !m.upper)
        .map((m) => {
          const own = width.get(m.label) ?? 0
          const cx = m.corners.reduce((sum, p) => sum + p[0], 0) / m.corners.length
          const cy = m.corners.reduce((sum, p) => sum + p[1], 0) / m.corners.length
          return (
            <g key={m.label}>
              <polygon
                fill="#d9a441"
                fillOpacity={0.55}
                points={points(m.corners)}
                stroke="#d9a441"
                strokeWidth={14}
              />
              {widths && own >= 250 && (
                <text
                  dominantBaseline="central"
                  fill="#1c1b19"
                  fontSize={Math.max(110, span / 34)}
                  fontWeight={600}
                  textAnchor="middle"
                  x={cx}
                  y={cy}
                >
                  {Math.round(own)}
                </text>
              )}
            </g>
          )
        })}
      {children}
    </svg>
  )
}
