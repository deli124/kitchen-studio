/** Where rooms are, in metres. Rooms meet on the middle of the walls between them and fill the plan. */
export type RoomKind =
  | 'living'
  | 'kitchenLiving'
  | 'kitchen'
  | 'bedroom'
  | 'kids'
  | 'office'
  | 'bath'
  | 'wc'
  | 'hall'
  | 'wardrobe'
export type RoomPlan = { kind: RoomKind; x: number; z: number; w: number; d: number }
export type DoorPlan = { x: number; z: number; width: number; kind: 'door' | 'entry' | 'open' }
export type WindowPlan = { x: number; z: number; width: number; tall?: boolean }
export type HomePlan = {
  w: number
  d: number
  rooms: RoomPlan[]
  doors: DoorPlan[]
  windows: WindowPlan[]
}

export const HOME_IDS = ['studio', 'one', 'two', 'three', 'four'] as const
export type HomeId = (typeof HOME_IDS)[number]
export const ROOM_IDS = ['living', 'bedroom', 'kids', 'bath', 'hall', 'office', 'wardrobe'] as const
export type SingleRoomId = (typeof ROOM_IDS)[number]

const r = (kind: RoomKind, x: number, z: number, w: number, d: number): RoomPlan => ({
  kind,
  x,
  z,
  w,
  d,
})
const door = (x: number, z: number, width = 0.8): DoorPlan => ({ x, z, width, kind: 'door' })
const entry = (x: number, z: number): DoorPlan => ({ x, z, width: 0.95, kind: 'entry' })
const open = (x: number, z: number, width: number): DoorPlan => ({ x, z, width, kind: 'open' })
const win = (x: number, z: number, width: number): WindowPlan => ({ x, z, width })

export const HOME_PLANS: Record<HomeId, HomePlan> = {
  studio: {
    w: 7,
    d: 5.6,
    rooms: [
      r('kitchenLiving', 0, 0, 7, 3.5),
      r('bath', 0, 3.5, 2.3, 2.1),
      r('hall', 2.3, 3.5, 2.5, 2.1),
      r('wardrobe', 4.8, 3.5, 2.2, 2.1),
    ],
    doors: [entry(3.2, 5.6), door(2.3, 4.6, 0.7), open(3.55, 3.5, 1.4), door(4.8, 4.6, 0.7)],
    windows: [win(5.2, 0, 1.8), win(7, 1.8, 1.4)],
  },
  one: {
    w: 8,
    d: 6.4,
    rooms: [
      r('living', 0, 0, 4.6, 4.2),
      r('kitchen', 4.6, 0, 3.4, 4.2),
      r('bath', 0, 4.2, 2.4, 2.2),
      r('hall', 2.4, 4.2, 3.4, 2.2),
      r('wardrobe', 5.8, 4.2, 2.2, 2.2),
    ],
    doors: [
      entry(3.2, 6.4),
      door(3.6, 4.2),
      door(5.2, 4.2),
      door(2.4, 5.2, 0.7),
      door(5.8, 5.4, 0.7),
    ],
    windows: [win(2.3, 0, 1.8), win(8, 2.2, 1.4)],
  },
  two: {
    w: 10.4,
    d: 7,
    rooms: [
      r('bedroom', 0, 0, 3.6, 4.4),
      r('living', 3.6, 0, 3.6, 4.4),
      r('kitchen', 7.2, 0, 3.2, 4.4),
      r('bath', 0, 4.4, 2.4, 2.6),
      r('wc', 2.4, 4.4, 1.3, 2.6),
      r('hall', 3.7, 4.4, 4.5, 2.6),
      r('wardrobe', 8.2, 4.4, 2.2, 2.6),
    ],
    doors: [
      entry(6.4, 7),
      door(4.4, 4.4, 0.9),
      door(7.7, 4.4),
      door(3.7, 6.2, 0.7),
      door(2.4, 6.4, 0.7),
      door(8.2, 5.9, 0.7),
      door(3.6, 3.7),
    ],
    windows: [win(1.8, 0, 1.6), win(5.4, 0, 1.8), win(10.4, 2.2, 1.4)],
  },
  three: {
    w: 11.6,
    d: 8.8,
    rooms: [
      r('bedroom', 0, 0, 4, 4.2),
      r('kids', 4, 0, 3.3, 4.2),
      r('kitchenLiving', 7.3, 0, 4.3, 8.8),
      r('hall', 0, 4.2, 7.3, 1.5),
      r('bath', 0, 5.7, 2.4, 3.1),
      r('wc', 2.4, 5.7, 1.4, 3.1),
      r('wardrobe', 3.8, 5.7, 1.5, 3.1),
      r('hall', 5.3, 5.7, 2, 3.1),
    ],
    doors: [
      entry(6.3, 8.8),
      open(6.3, 5.7, 1.5),
      door(3.4, 4.2),
      door(4.6, 4.2),
      open(7.3, 4.95, 1.2),
      door(1.6, 5.7, 0.7),
      door(3.1, 5.7, 0.7),
      door(4.5, 5.7, 0.7),
    ],
    windows: [win(2, 0, 1.6), win(5.6, 0, 1.5), win(9.5, 0, 1.8), win(11.6, 5.6, 1.8)],
  },
  four: {
    w: 13.4,
    d: 9,
    rooms: [
      r('bedroom', 0, 0, 4, 4.3),
      r('kids', 4, 0, 3.2, 4.3),
      r('office', 7.2, 0, 2.8, 4.3),
      r('kitchen', 10, 0, 3.4, 4.3),
      r('hall', 0, 4.3, 8.6, 1.5),
      r('bath', 0, 5.8, 2.5, 3.2),
      r('wc', 2.5, 5.8, 1.4, 3.2),
      r('wardrobe', 3.9, 5.8, 2, 3.2),
      r('hall', 5.9, 5.8, 2.7, 3.2),
      r('living', 8.6, 4.3, 4.8, 4.7),
    ],
    doors: [
      entry(7.3, 9),
      open(7.3, 5.8, 1.8),
      door(3.4, 4.3),
      door(4.6, 4.3),
      door(7.8, 4.3),
      open(8.6, 5.05, 1.2),
      open(11.7, 4.3, 1.4),
      door(1.7, 5.8, 0.7),
      door(3.2, 5.8, 0.7),
      door(4.6, 5.8, 0.7),
    ],
    windows: [
      win(2, 0, 1.6),
      win(5.6, 0, 1.5),
      win(8.6, 0, 1.4),
      win(13.4, 2, 1.4),
      win(13.4, 6.8, 2),
    ],
  },
}

const SINGLE: Record<SingleRoomId, { w: number; d: number }> = {
  living: { w: 5, d: 4.2 },
  bedroom: { w: 3.8, d: 4 },
  kids: { w: 3.2, d: 4 },
  bath: { w: 2.4, d: 2.2 },
  hall: { w: 3, d: 2 },
  office: { w: 3, d: 3.4 },
  wardrobe: { w: 2.4, d: 2.2 },
}

/** One room of the given clear size, with a door at the front and a window at the back. */
export function singleRoom(kind: SingleRoomId, w: number, d: number): HomePlan {
  const outerW = w + 0.2
  const outerD = d + 0.2
  return {
    w: outerW,
    d: outerD,
    rooms: [r(kind, 0, 0, outerW, outerD)],
    doors: [
      kind === 'hall'
        ? entry(Math.min(0.8, outerW / 2), outerD)
        : door(Math.min(0.8, outerW / 2), outerD),
    ],
    windows: ['bath', 'hall', 'wardrobe'].includes(kind)
      ? []
      : [win(outerW / 2, 0, Math.min(1.8, outerW * 0.45))],
  }
}

export const singleRoomSize = (kind: SingleRoomId) => SINGLE[kind]

/** Stretches a plan to another size and, if asked, turns it left to right. */
export function fitPlan(plan: HomePlan, w: number, d: number, mirror: boolean): HomePlan {
  const sx = w / plan.w
  const sz = d / plan.d
  const snap = (n: number) => Math.round(n * 100) / 100
  const X = (x: number) => snap(mirror ? w - x * sx : x * sx)
  const Z = (z: number) => snap(z * sz)
  return {
    w,
    d,
    rooms: plan.rooms.map((room) => {
      const a = X(room.x)
      const b = X(room.x + room.w)
      return {
        kind: room.kind,
        x: Math.min(a, b),
        z: Z(room.z),
        w: snap(Math.abs(b - a)),
        d: snap(Z(room.z + room.d) - Z(room.z)),
      }
    }),
    doors: plan.doors.map((o) => ({ ...o, x: X(o.x), z: Z(o.z) })),
    windows: plan.windows.map((o) => ({ ...o, x: X(o.x), z: Z(o.z) })),
  }
}
