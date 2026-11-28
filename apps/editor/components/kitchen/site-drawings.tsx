'use client'

import {
  BORDER_WIDTH,
  type ElectricKind,
  type MessageKey,
  type Plumbing,
  type RoomTiling,
  type SitePlan,
  type Wiring,
} from '@kitchen/quote'
import type { ReactNode } from 'react'
import { Dimension, textSize } from './drawing-sheet'
import { useT } from './lang'
import { CIRCUIT_COLOUR, PIPE_COLOUR } from './mep-colours'

const shape = (points: [number, number][]) => points.map((p) => p.join(',')).join(' ')
const ELECTRIC = '#b3261e'
const LIGHT = '#b8730a'

/** Walls, doors and windows, and the furniture faintly, under whatever a drawing adds on top. */
function Base({
  site,
  title,
  furniture,
  children,
}: {
  site: SitePlan
  title: string
  furniture: boolean
  children: (size: number) => ReactNode
}) {
  const { floor } = site
  const width = floor.max[0] - floor.min[0]
  const height = floor.max[1] - floor.min[1]
  const size = textSize(Math.max(width, height * 1.5))
  const pad = size * 3
  return (
    <svg
      className="kd-svg"
      role="img"
      viewBox={`${floor.min[0] - pad} ${floor.min[1] - pad} ${width + pad * 2} ${height + pad * 2}`}
    >
      <title>{title}</title>
      {furniture &&
        floor.modules
          .filter((m) => !m.upper)
          .map((m) => (
            <polygon
              key={m.label}
              points={shape(m.corners)}
              style={{ fill: '#f3efe7', stroke: '#b9b1a4', strokeWidth: 0.6 }}
            />
          ))}
      {floor.walls.map((wall, i) => (
        <polygon className="kd-wall" key={i} points={shape(wall.corners)} />
      ))}
      {floor.openings.map((opening, i) => (
        <polygon className={`kd-${opening.kind}`} key={i} points={shape(opening.corners)} />
      ))}
      {children(size)}
    </svg>
  )
}

/** Each room with its name, its two sizes between the walls and its floor area. */
export function SizePlan({ site, title }: { site: SitePlan; title: string }) {
  const { t } = useT()
  return (
    <Base furniture site={site} title={title}>
      {(size) =>
        site.rooms.map((room) => {
          const [cx, cy] = [(room.min[0] + room.max[0]) / 2, (room.min[1] + room.max[1]) / 2]
          const w = room.max[0] - room.min[0]
          const font = Math.min(size * 1.1, w / 7)
          return (
            <g key={`${room.name}${room.min.join()}`}>
              <Dimension
                at={room.min[1] + size * 1.6}
                from={room.min[0]}
                size={Math.min(size, w / 8)}
                to={room.max[0]}
              />
              <Dimension
                at={room.min[0] + size * 1.6}
                from={room.min[1]}
                size={Math.min(size, (room.max[1] - room.min[1]) / 8)}
                to={room.max[1]}
                vertical
              />
              <text className="kd-label" fontSize={font} textAnchor="middle" x={cx} y={cy}>
                {room.name}
              </text>
              <text fontSize={font * 0.85} textAnchor="middle" x={cx} y={cy + font * 1.2}>
                {room.area} {t('m2')}
              </text>
            </g>
          )
        })
      }
    </Base>
  )
}

/**
 * The floors that are laid piece by piece, every piece drawn where it lies: whole ones plain, cut
 * ones tinted, so the tiler sees where the cuts fall before the first tile is down.
 */
export function TilePlan({
  site,
  tilings,
  title,
}: {
  site: SitePlan
  tilings: RoomTiling[]
  title: string
}) {
  return (
    <Base furniture={false} site={site} title={title}>
      {(size) =>
        tilings.map((laid) => {
          const room = site.rooms[laid.room]!
          const [cx, cy] = [(room.min[0] + room.max[0]) / 2, (room.min[1] + room.max[1]) / 2]
          const font = Math.min(size, (room.max[0] - room.min[0]) / 9)
          return (
            <g data-tile-room={laid.name} key={`${laid.room}`}>
              {laid.tiling.tiles.map((tile, i) => (
                <polygon
                  // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one layout, drawn together
                  key={i}
                  points={shape(tile.corners)}
                  style={{
                    fill: tile.whole ? '#fbfaf7' : '#f3dcae',
                    stroke: '#8d8478',
                    strokeWidth: 0.5,
                  }}
                />
              ))}
              <text className="kd-label" fontSize={font} textAnchor="middle" x={cx} y={cy}>
                {laid.name}
              </text>
              <text
                className="kd-label"
                fontSize={font * 0.8}
                textAnchor="middle"
                x={cx}
                y={cy + font * 1.2}
              >
                {laid.width}×{laid.height} · {laid.tiling.pieces}
              </text>
            </g>
          )
        })
      }
    </Base>
  )
}

/** Room by room: what the floor is laid with, and how many whole, cut and bought. */
export function TileLegend({ tilings }: { tilings: RoomTiling[] }) {
  const { t } = useT()
  return (
    <div className="kd-legend" data-testid="tile-legend">
      <ul>
        {tilings.map((laid) => (
          <li key={`${laid.room}`}>
            <b>{laid.name}</b>: {laid.product ? `${laid.product}, ` : ''}
            {laid.width}×{laid.height} ·{' '}
            {t('tileCount', { w: laid.tiling.whole, c: laid.tiling.cut, n: laid.tiling.pieces })}
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * The circuits from the panel to their points. Every circuit is one line in its kind's colour,
 * named where it leaves the panel's neighbourhood; the lines run along the walls' directions and
 * show what is fed from what, not where the electrician must chase the wall.
 */
export function WiringPlan({
  site,
  wiring,
  title,
}: {
  site: SitePlan
  wiring: Wiring
  title: string
}) {
  const { panel, circuits } = wiring
  return (
    <Base furniture site={site} title={title}>
      {(size) => (
        <g data-testid="wiring-plan">
          {circuits.map((circuit, n) => {
            // Lines that share a stretch are set a little apart, so each can be told from the next.
            const shift = ((n % 7) - 3) * size * 0.16
            const points = circuit.path.map(([x, y]) => `${x + shift},${y + shift}`).join(' ')
            const tag = circuit.path[Math.min(circuit.path.length - 1, 2)]!
            return (
              <g data-circuit={circuit.id} key={circuit.id}>
                <polyline
                  points={points}
                  style={{
                    fill: 'none',
                    stroke: CIRCUIT_COLOUR[circuit.kind],
                    strokeWidth: circuit.cable === '6' ? 2.4 : circuit.cable === '2.5' ? 1.6 : 1,
                    strokeDasharray: circuit.kind === 'light' ? '5 3' : undefined,
                  }}
                />
                {circuit.path.slice(1).map(([x, y], i) => (
                  <circle
                    cx={x + shift}
                    cy={y + shift}
                    // biome-ignore lint/suspicious/noArrayIndexKey: the points of one circuit, drawn together
                    key={i}
                    r={size * 0.14}
                    style={{ fill: CIRCUIT_COLOUR[circuit.kind], stroke: 'none' }}
                  />
                ))}
                <text
                  className="kd-label"
                  fontSize={size * 0.62}
                  style={{ fill: CIRCUIT_COLOUR[circuit.kind] }}
                  x={tag[0] + shift + size * 0.3}
                  y={tag[1] + shift - size * 0.3}
                >
                  {circuit.id}
                </text>
              </g>
            )
          })}
          {panel && (
            <g data-testid="wiring-panel">
              <rect
                height={size * 1.1}
                style={{ fill: '#1c1a17', stroke: '#1c1a17' }}
                width={size * 1.7}
                x={panel.at[0] - size * 0.85}
                y={panel.at[1] - size * 0.55}
              />
              <text
                fontSize={size * 0.7}
                style={{ fill: '#fff', fontWeight: 700 }}
                textAnchor="middle"
                x={panel.at[0]}
                y={panel.at[1] + size * 0.25}
              >
                ЩР
              </text>
            </g>
          )}
        </g>
      )}
    </Base>
  )
}

/** The panel's schedule: every circuit with what it feeds, its breaker, its cable and its length. */
export function WiringLegend({ wiring }: { wiring: Wiring }) {
  const { t } = useT()
  return (
    <div className="kd-legend" data-testid="wiring-legend">
      <ul>
        {wiring.circuits.map((circuit) => (
          <li key={circuit.id}>
            <b style={{ color: CIRCUIT_COLOUR[circuit.kind] }}>{circuit.id}</b>
            {t(`wc_${circuit.kind}`)}
            {circuit.rooms.length > 0 && circuit.points > 1 ? ` (${circuit.rooms.join(', ')})` : ''}
            :{' '}
            {t('wiringLine', {
              a: circuit.breaker,
              s: circuit.cable.replace('.', ','),
              m: circuit.length,
              r: circuit.rcd ? ` + ${t('l_w_rcd')}` : '',
            })}
          </li>
        ))}
      </ul>
      <p>
        {t('wiringTotal', {
          a: wiring.cable['1.5'],
          b: wiring.cable['2.5'],
          c: wiring.cable['6'],
          n: wiring.breakers,
          r: wiring.rcds,
        })}{' '}
        {t('wiringNote')}
      </p>
    </div>
  )
}

/**
 * The water pipes from the riser to the taps and drains: cold, hot and the drain, one line a room,
 * along the walls' two directions. A sketch for the plumber, as the circuits are for the electrician.
 */
export function PlumbingPlan({
  site,
  plumbing,
  title,
}: {
  site: SitePlan
  plumbing: Plumbing
  title: string
}) {
  const { riser, runs } = plumbing
  const offset = { cold: -1, hot: 0, drain: 1 } as const
  return (
    <Base furniture site={site} title={title}>
      {(size) => (
        <g data-testid="plumbing-plan">
          {runs.map((run) => {
            const shift = offset[run.kind] * size * 0.22
            return (
              <g data-pipe={run.id} key={run.id}>
                <polyline
                  points={run.path.map(([x, y]) => `${x + shift},${y + shift}`).join(' ')}
                  style={{
                    fill: 'none',
                    stroke: PIPE_COLOUR[run.kind],
                    strokeWidth: run.kind === 'drain' ? 2 : 1.4,
                    strokeDasharray: run.kind === 'drain' ? '6 3' : undefined,
                  }}
                />
                <text
                  className="kd-label"
                  fontSize={size * 0.6}
                  style={{ fill: PIPE_COLOUR[run.kind] }}
                  x={(run.path[1] ?? run.path[0]!)[0] + shift + size * 0.3}
                  y={(run.path[1] ?? run.path[0]!)[1] + shift - size * 0.3}
                >
                  {run.id}
                </text>
              </g>
            )
          })}
          {site.water.map((point) => (
            <rect
              height={size * 0.5}
              key={point.key}
              style={{ fill: '#fff', stroke: PIPE_COLOUR.cold, strokeWidth: 1.2 }}
              width={size * 0.5}
              x={point.at[0] - size * 0.25}
              y={point.at[1] - size * 0.25}
            />
          ))}
          {riser && (
            <g data-testid="plumbing-riser">
              <circle
                cx={riser.at[0]}
                cy={riser.at[1]}
                r={size * 0.45}
                style={{ fill: '#1c1a17', stroke: '#1c1a17' }}
              />
              <text
                fontSize={size * 0.5}
                style={{ fill: '#fff', fontWeight: 700 }}
                textAnchor="middle"
                x={riser.at[0]}
                y={riser.at[1] + size * 0.18}
              >
                Ст
              </text>
            </g>
          )}
        </g>
      )}
    </Base>
  )
}

/** Each pipe run with its room, points and metres, the totals, and that it is a sketch. */
export function PlumbingLegend({ plumbing }: { plumbing: Plumbing }) {
  const { t } = useT()
  return (
    <div className="kd-legend" data-testid="plumbing-legend">
      <ul>
        {plumbing.runs.map((run) => (
          <li key={run.id}>
            <b style={{ color: PIPE_COLOUR[run.kind] }}>{run.id}</b>
            {t(`pk_${run.kind}`)} ({run.room}):{' '}
            {t('plumbingLine', { m: run.length, n: run.points })}
          </li>
        ))}
      </ul>
      <p>
        {t('plumbingTotal', {
          c: plumbing.pipe.cold,
          h: plumbing.pipe.hot,
          d: plumbing.pipe.drain,
          s: plumbing.supply,
          r: plumbing.drains,
        })}{' '}
        {t('plumbingNote')}
      </p>
    </div>
  )
}

/** The finished ceiling of every room, any lowered border, and where the lights go. */
export function CeilingPlan({ site, title }: { site: SitePlan; title: string }) {
  const { t } = useT()
  return (
    <Base furniture={false} site={site} title={title}>
      {(size) =>
        site.rooms.map((room) => {
          const w = room.max[0] - room.min[0]
          const d = room.max[1] - room.min[1]
          const font = Math.min(size * 0.9, w / 9)
          const { border } = room
          const band = room.band?.width ?? BORDER_WIDTH
          const [first, second] = room.lights
          return (
            <g key={`${room.name}${room.min.join()}`}>
              <rect
                height={d}
                style={{
                  fill: border ? '#f1ebdf' : '#fbf8f2',
                  stroke: '#b9b1a4',
                  strokeWidth: 0.6,
                }}
                width={w}
                x={room.min[0]}
                y={room.min[1]}
              />
              {border && (
                <rect
                  data-band={band}
                  height={d - band * 2}
                  style={{
                    fill: '#fbf8f2',
                    stroke: '#8a6424',
                    strokeDasharray: '6 4',
                    strokeWidth: 1,
                  }}
                  width={w - band * 2}
                  x={room.min[0] + band}
                  y={room.min[1] + band}
                />
              )}
              {room.band?.light && (
                // The strip in the cove, just inside the band's edge.
                <rect
                  height={d - band * 2 - 60}
                  style={{ fill: 'none', stroke: '#d89a2b', strokeWidth: 1.4 }}
                  width={w - band * 2 - 60}
                  x={room.min[0] + band + 30}
                  y={room.min[1] + band + 30}
                />
              )}
              {room.band && (
                <Dimension
                  at={room.min[1] + d / 2}
                  from={room.min[0]}
                  size={Math.min(size * 0.8, band / 4)}
                  to={room.min[0] + band}
                />
              )}
              {room.lights.map(([x, y]) => (
                <g key={`${x},${y}`} stroke={LIGHT} strokeWidth={1.1}>
                  <circle cx={x} cy={y} r={size * 0.5} style={{ fill: '#fff' }} />
                  <line x1={x - size * 0.75} x2={x + size * 0.75} y1={y} y2={y} />
                  <line x1={x} x2={x} y1={y - size * 0.75} y2={y + size * 0.75} />
                </g>
              ))}
              {first && (
                <>
                  {/* From the wall to the first light, then on to the next: enough to set the rest out. */}
                  <Dimension
                    at={first[1] - size * 1.3}
                    from={room.min[0]}
                    size={Math.min(size * 0.8, (first[0] - room.min[0]) / 4)}
                    to={first[0]}
                  />
                  {second && second[1] === first[1] && (
                    <Dimension
                      at={first[1] - size * 1.3}
                      from={first[0]}
                      size={Math.min(size * 0.8, (second[0] - first[0]) / 4)}
                      to={second[0]}
                    />
                  )}
                  {/* Down from the wall at the far end of the row, clear of the sizes along it. */}
                  <Dimension
                    at={Math.max(...room.lights.map((light) => light[0])) + size * 1.3}
                    from={room.min[1]}
                    size={Math.min(size * 0.8, (first[1] - room.min[1]) / 4)}
                    to={first[1]}
                    vertical
                  />
                </>
              )}
              <text
                className="kd-label"
                fontSize={font}
                textAnchor="middle"
                x={room.min[0] + w / 2}
                y={room.max[1] - font * 1.6}
              >
                {room.name}
              </text>
              <text
                fontSize={font * 0.85}
                textAnchor="middle"
                x={room.min[0] + w / 2}
                y={room.max[1] - font * 0.5}
              >
                {room.band
                  ? t(room.band.light ? 'siteCove' : 'siteBand', {
                      n: Math.round(room.band.at),
                      m: Math.round(room.band.middle),
                    })
                  : t('siteFinished', { n: Math.round(room.finished) })}
              </text>
            </g>
          )
        })
      }
    </Base>
  )
}

function Mark({ kind, x, y, size }: { kind: ElectricKind; x: number; y: number; size: number }) {
  const r = size * 0.42
  if (kind === 'power')
    return (
      <rect
        height={r * 2}
        style={{ fill: ELECTRIC, stroke: 'none' }}
        width={r * 2}
        x={x - r}
        y={y - r}
      />
    )
  if (kind === 'switch')
    return (
      <g stroke={ELECTRIC} strokeWidth={1.3}>
        <circle cx={x} cy={y} r={r} style={{ fill: '#fff' }} />
        <line x1={x} x2={x + r * 1.7} y1={y} y2={y - r * 1.7} />
      </g>
    )
  return (
    <g fill={ELECTRIC}>
      <circle cx={kind === 'socketDouble' ? x - r * 0.9 : x} cy={y} r={r} />
      {kind === 'socketDouble' && <circle cx={x + r * 0.9} cy={y} r={r} />}
    </g>
  )
}

/** Every socket, power outlet and switch on the plan, with its height above the floor. */
export function ElectricPlan({ site, title }: { site: SitePlan; title: string }) {
  return (
    <Base furniture site={site} title={title}>
      {(size) =>
        site.points.map((point, i) => (
          <g key={i}>
            <Mark kind={point.kind} size={size} x={point.at[0]} y={point.at[1]} />
            <text
              fontSize={size * 0.62}
              style={{ fill: ELECTRIC, paintOrder: 'stroke', stroke: '#fff', strokeWidth: 2.5 }}
              x={point.at[0] + size * 1.05}
              // Points close together, or one above another, are written on separate lines.
              y={
                point.at[1] +
                size * 0.25 +
                site.points
                  .slice(0, i)
                  .filter(
                    (p) =>
                      Math.abs(p.at[0] - point.at[0]) < size * 2.6 &&
                      Math.abs(p.at[1] - point.at[1]) < size * 0.7,
                  ).length *
                  size *
                  0.7
              }
            >
              h={point.height}
            </text>
          </g>
        ))
      }
    </Base>
  )
}

/** What the symbols mean and how many of each there are, with every point listed by room. */
export function ElectricLegend({ site }: { site: SitePlan }) {
  const { t } = useT()
  const use = (point: SitePlan['points'][number]) =>
    t(
      (/^[a-z]+[A-Z]|^(fridge|oven|microwave|dishwasher|hood)$/.test(point.use)
        ? `a_${point.use}`
        : `use_${point.use}`) as MessageKey,
    )
  const rooms = [...new Set(site.points.map((p) => p.room))]
  return (
    <div className="kd-legend">
      <ul>
        {(['socket', 'socketDouble', 'power', 'switch'] as const).map((kind) => (
          <li key={kind}>
            <svg aria-hidden="true" viewBox="-12 -12 24 24">
              <Mark kind={kind} size={12} x={0} y={0} />
            </svg>
            {t(`e_${kind}`)}: <b>{site.counts[kind]}</b>
          </li>
        ))}
      </ul>
      <table>
        <tbody>
          {rooms.map((room) => (
            <tr key={room}>
              <th>{room}</th>
              <td>
                {site.points
                  .filter((p) => p.room === room)
                  .map((p) => `${t(`e_${p.kind}`)} h=${p.height} (${use(p)})`)
                  .join('; ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
