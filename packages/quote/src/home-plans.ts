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

/**
 * Flats as they are built and lived in in Kazakhstan. The sizes follow what is on the market, not
 * any one developer's drawing: new flats in Astana average about 39, 59 and 85 m² for one, two and
 * three rooms, and the older housing most people still live in about 35, 47 and 67 m². New flats
 * keep to the rules for them: a kitchen of at least 9 m² (12 m² with three rooms or more) and a
 * separate toilet from three rooms up. The room-by-room split is ours.
 */
export const NEW_HOME_IDS = ['studio', 'one', 'euro2', 'two', 'euro3', 'three', 'four'] as const
/** Khrushchev-era and "improved" panel blocks: a 6 m² kitchen, and a room you walk through. */
export const OLD_HOME_IDS = ['old1', 'old2', 'old3'] as const
export const HOME_IDS = [...NEW_HOME_IDS, ...OLD_HOME_IDS] as const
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
  // 30 m²: one room to cook, sit and sleep in.
  studio: {
    w: 5,
    d: 6.6,
    rooms: [
      r('kitchenLiving', 0, 0, 5, 4.4),
      r('bath', 0, 4.4, 2.2, 2.2),
      r('hall', 2.2, 4.4, 2.8, 2.2),
    ],
    doors: [entry(3.6, 6.6), door(2.2, 5.5, 0.7), open(3.6, 4.4, 1.2)],
    windows: [win(2.5, 0, 1.8)],
  },
  // 40 m²: a room of 16 m² and a kitchen of 11.
  one: {
    w: 6.6,
    d: 6.6,
    rooms: [
      r('living', 0, 0, 3.9, 4.4),
      r('kitchen', 3.9, 0, 2.7, 4.4),
      r('bath', 0, 4.4, 2.3, 2.2),
      r('hall', 2.3, 4.4, 4.3, 2.2),
    ],
    doors: [entry(4.4, 6.6), door(3.1, 4.4), door(5.2, 4.4), door(2.3, 5.5, 0.7)],
    windows: [win(1.95, 0, 1.8), win(5.25, 0, 1.4)],
  },
  // 46 m², sold as two rooms: a kitchen-living room and one bedroom.
  euro2: {
    w: 7.2,
    d: 6.9,
    rooms: [
      r('kitchenLiving', 0, 0, 4.2, 4.6),
      r('bedroom', 4.2, 0, 3, 4.6),
      r('bath', 0, 4.6, 2.4, 2.3),
      r('hall', 2.4, 4.6, 4.8, 2.3),
    ],
    doors: [entry(4.4, 6.9), open(3.3, 4.6, 1.2), door(5.4, 4.6), door(2.4, 5.75, 0.7)],
    windows: [win(2.1, 0, 1.8), win(5.7, 0, 1.5)],
  },
  // 60 m²: two rooms of their own, a kitchen of 12 m² and a store room off the hall.
  two: {
    w: 10.1,
    d: 6.6,
    rooms: [
      r('bedroom', 0, 0, 3.2, 4.3),
      r('living', 3.2, 0, 3.8, 4.3),
      r('kitchen', 7, 0, 3.1, 4.3),
      r('wardrobe', 0, 4.3, 1.4, 2.3),
      r('hall', 1.4, 4.3, 6.7, 2.3),
      r('bath', 8.1, 4.3, 2, 2.3),
    ],
    doors: [
      entry(4.6, 6.6),
      door(2.4, 4.3),
      door(5.1, 4.3, 0.9),
      door(7.55, 4.3),
      door(1.4, 5.45, 0.7),
      door(8.1, 5.45, 0.7),
    ],
    windows: [win(1.6, 0, 1.5), win(5.1, 0, 1.8), win(8.55, 0, 1.4)],
  },
  // 69 m², sold as three rooms: a kitchen-living room and two bedrooms.
  euro3: {
    w: 10.8,
    d: 7,
    rooms: [
      r('bedroom', 0, 0, 3.4, 4.5),
      r('kids', 3.4, 0, 3, 4.5),
      r('kitchenLiving', 6.4, 0, 4.4, 4.5),
      r('bath', 0, 4.5, 2.2, 2.5),
      r('hall', 2.2, 4.5, 6, 2.5),
      r('wc', 8.2, 4.5, 1.1, 2.5),
      r('wardrobe', 9.3, 4.5, 1.5, 2.5),
    ],
    doors: [
      entry(5.2, 7),
      door(2.8, 4.5),
      door(4.9, 4.5),
      open(7.3, 4.5, 1.2),
      door(2.2, 5.75, 0.7),
      door(8.2, 6.4, 0.7),
      door(10.05, 4.5, 0.7),
    ],
    windows: [win(1.7, 0, 1.5), win(4.9, 0, 1.5), win(8.6, 0, 2)],
  },
  // 85 m²: three rooms on one side, the kitchen of 12 m² on the other, bath and toilet apart.
  three: {
    w: 11.1,
    d: 8.4,
    rooms: [
      r('bedroom', 0, 0, 3.5, 4),
      r('kids', 3.5, 0, 3, 4),
      r('living', 6.5, 0, 4.6, 4),
      r('hall', 0, 4, 11.1, 1.3),
      r('bath', 0, 5.3, 2.1, 3.1),
      r('wc', 2.1, 5.3, 1.1, 3.1),
      r('wardrobe', 3.2, 5.3, 1.5, 3.1),
      r('hall', 4.7, 5.3, 2.2, 3.1),
      r('kitchen', 6.9, 5.3, 4.2, 3.1),
    ],
    doors: [
      entry(5.8, 8.4),
      open(5.8, 5.3, 1.4),
      door(2.6, 4),
      door(5, 4),
      door(8, 4, 0.9),
      door(1.4, 5.3, 0.7),
      door(2.65, 5.3, 0.7),
      door(3.95, 5.3, 0.7),
      door(8.3, 5.3),
    ],
    windows: [win(1.75, 0, 1.6), win(5, 0, 1.5), win(8.8, 0, 1.8), win(11.1, 6.85, 1.4)],
  },
  // 110 m².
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
  // 32 m²: a room of 18 m², a kitchen of 6, and the bathroom behind the kitchen.
  old1: {
    w: 6,
    d: 6,
    rooms: [
      r('living', 0, 0, 3.4, 6),
      r('kitchen', 3.4, 0, 2.6, 2.7),
      r('hall', 3.4, 2.7, 2.6, 1.3),
      r('bath', 3.4, 4, 2.6, 2),
    ],
    doors: [entry(6, 3.35), door(3.4, 3.35), door(4, 2.7), door(4.7, 4, 0.7)],
    windows: [win(1.7, 0, 1.6), win(4.7, 0, 1.2)],
  },
  // 47 m²: the bedroom is reached through the living room, with a store room behind it.
  old2: {
    w: 8.8,
    d: 6,
    rooms: [
      r('bedroom', 0, 0, 2.9, 4.4),
      r('wardrobe', 0, 4.4, 2.9, 1.6),
      r('living', 2.9, 0, 3.3, 6),
      r('kitchen', 6.2, 0, 2.6, 2.7),
      r('hall', 6.2, 2.7, 2.6, 1.3),
      r('bath', 6.2, 4, 2.6, 2),
    ],
    doors: [
      entry(8.8, 3.35),
      door(6.2, 3.35),
      door(6.8, 2.7),
      door(7.5, 4, 0.7),
      door(2.9, 3.6),
      door(2.9, 5.2, 0.7),
    ],
    windows: [win(1.45, 0, 1.4), win(4.55, 0, 1.8), win(7.5, 0, 1.2)],
  },
  // 68 m²: three rooms off a corridor, a kitchen of 8 m², bath and toilet apart.
  old3: {
    w: 9.7,
    d: 7.75,
    rooms: [
      r('bedroom', 0, 0, 3, 3.9),
      r('living', 3, 0, 3.8, 3.9),
      r('kids', 6.8, 0, 2.9, 3.9),
      r('hall', 0, 3.9, 9.7, 1.25),
      r('bath', 0, 5.15, 2.2, 2.6),
      r('wc', 2.2, 5.15, 1.1, 2.6),
      r('hall', 3.3, 5.15, 2.9, 2.6),
      r('kitchen', 6.2, 5.15, 3.5, 2.6),
    ],
    doors: [
      entry(4.75, 7.75),
      open(4.75, 5.15, 1.3),
      door(2.3, 3.9),
      door(5, 3.9, 0.9),
      door(8.25, 3.9),
      door(1.3, 5.15, 0.7),
      door(2.75, 5.15, 0.7),
      door(6.8, 5.15),
    ],
    windows: [win(1.5, 0, 1.4), win(4.9, 0, 1.8), win(8.25, 0, 1.3), win(9.7, 6.45, 1.3)],
  },
}

/** Half a wall is lost on every side of a room: an outside wall is twice as thick as one inside. */
const OUTER_HALF = 0.1
const INNER_HALF = 0.05

/** One room's floor inside its walls, in m². */
export function roomArea(plan: HomePlan, room: RoomPlan): number {
  const lost = (at: number, edge: number) =>
    at < 1e-6 || at > edge - 1e-6 ? OUTER_HALF : INNER_HALF
  return (
    (room.w - lost(room.x, plan.w) - lost(room.x + room.w, plan.w)) *
    (room.d - lost(room.z, plan.d) - lost(room.z + room.d, plan.d))
  )
}

/** Floor area in m² as a flat is sold: inside the walls, room by room. */
export function floorArea(plan: HomePlan): number {
  return plan.rooms.reduce((sum, room) => sum + roomArea(plan, room), 0)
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
