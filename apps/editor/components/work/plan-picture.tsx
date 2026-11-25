import type { HomePlan, RoomKind } from '@kitchen/quote/home-plans'

const TINT: Record<RoomKind, string> = {
  living: '#3b4a5a',
  kitchenLiving: '#4a4536',
  kitchen: '#54472f',
  bedroom: '#3f3d55',
  kids: '#3d5048',
  office: '#46423c',
  bath: '#33505a',
  wc: '#33505a',
  hall: '#3a3a3a',
  wardrobe: '#4d3f3a',
}

/** A plan small enough for a card: rooms, doors and windows. */
export function PlanPicture({ plan, className }: { plan: HomePlan; className?: string }) {
  const pad = 0.3
  return (
    <svg
      aria-hidden="true"
      className={className}
      viewBox={`${-pad} ${-pad} ${plan.w + pad * 2} ${plan.d + pad * 2}`}
    >
      {plan.rooms.map((room) => (
        <rect
          fill={TINT[room.kind]}
          height={room.d}
          key={`${room.x},${room.z}`}
          stroke="#d8cfbf"
          strokeWidth={0.1}
          width={room.w}
          x={room.x}
          y={room.z}
        />
      ))}
      <rect
        fill="none"
        height={plan.d}
        stroke="#d8cfbf"
        strokeWidth={0.2}
        width={plan.w}
        x={0}
        y={0}
      />
      {plan.doors.map((o) => {
        const vertical = plan.rooms.every(
          (room) =>
            !(
              o.x > room.x + 0.05 &&
              o.x < room.x + room.w - 0.05 &&
              (Math.abs(room.z - o.z) < 0.02 || Math.abs(room.z + room.d - o.z) < 0.02)
            ),
        )
        return (
          <line
            key={`${o.x},${o.z}`}
            stroke={o.kind === 'entry' ? '#d9a441' : '#22211f'}
            strokeWidth={0.24}
            x1={vertical ? o.x : o.x - o.width / 2}
            x2={vertical ? o.x : o.x + o.width / 2}
            y1={vertical ? o.z - o.width / 2 : o.z}
            y2={vertical ? o.z + o.width / 2 : o.z}
          />
        )
      })}
      {plan.windows.map((o) => {
        const vertical = o.x < 0.02 || o.x > plan.w - 0.02
        return (
          <line
            key={`w${o.x},${o.z}`}
            stroke="#8fc7e0"
            strokeWidth={0.16}
            x1={vertical ? o.x : o.x - o.width / 2}
            x2={vertical ? o.x : o.x + o.width / 2}
            y1={vertical ? o.z - o.width / 2 : o.z}
            y2={vertical ? o.z + o.width / 2 : o.z}
          />
        )
      })}
    </svg>
  )
}
