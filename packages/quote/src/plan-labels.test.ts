import { describe, expect, test } from 'bun:test'
import {
  areaScale,
  labelPartitions,
  labelScale,
  labelSeal,
  labelUse,
  type PlanLabel,
  type PlanReader,
  printedArea,
  printedPlan,
  roomLabels,
} from './plan-labels'
import { findRooms } from './room-finder'

const wall = (start: [number, number], end: [number, number]) => ({
  start,
  end,
  thickness: 0.2,
  openings: [],
})
/** One room, 8.2 by 3.2 between the middles of its walls: 8 by 3 of floor. */
const long = [
  wall([0, 0], [8.2, 0]),
  wall([8.2, 0], [8.2, 3.2]),
  wall([0, 3.2], [8.2, 3.2]),
  wall([0, 0], [0, 3.2]),
]
const label = (kind: PlanLabel['kind'], area: number, x: number, y: number): PlanLabel => ({
  kind,
  area,
  at: [x, y],
})

describe('what is printed on a plan, put to use', () => {
  test('a name says what the room is furnished as', () => {
    expect(labelUse(label('kitchen', 12, 0, 0))).toBe('kitchen')
    expect(labelUse(label('kitchenLiving', 25, 0, 0))).toBe('kitchenLiving')
    expect(labelUse(label('bedroom', 14, 0, 0))).toBe('bedroom')
    // "С/У" is a toilet when it is small and a bathroom when it is not.
    expect(labelUse(label('wet', 1.6, 0, 0))).toBe('wc')
    expect(labelUse(label('wet', 4.2, 0, 0))).toBe('bath')
    expect(labelUse(label('store', 3, 0, 0))).toBe('wardrobe')
    expect(labelUse(label('outside', 3, 0, 0))).toBeNull()
    expect(labelUse(label('', 3, 0, 0))).toBeNull()
  })

  test('two names in one room are two rooms, the wall where their areas say', () => {
    const rooms = findRooms(long)
    expect(rooms).toHaveLength(1)
    expect(roomLabels(rooms, [label('living', 16, 2, 1.6), label('bedroom', 8, 6.5, 1.6)])).toEqual(
      [null],
    )
    // Two thirds and one third of 8 metres: the wall at 5.33 from the inner face, which is at 0.1.
    const [added, ...more] = labelPartitions(rooms, [
      label('living', 16, 2, 1.6),
      label('bedroom', 8, 6.5, 1.6),
    ])
    expect(more).toEqual([])
    expect(added!.start[0]).toBe(added!.end[0])
    expect(added!.start[0]).toBeCloseTo(0.1 + 16 / 3, 1)
    expect(added!.start[1]).toBeLessThan(0.11)
    expect(added!.end[1]).toBeGreaterThan(3.09)
    const split = findRooms([...long, added!]).sort((a, b) => b.area - a.area)
    expect(split).toHaveLength(2)
    expect(split[0]!.area).toBeCloseTo(16, 0)
    expect(split[1]!.area).toBeCloseTo(8, 0)
    // And each now has its one name.
    const named = roomLabels(split, [label('living', 16, 2, 1.6), label('bedroom', 8, 6.5, 1.6)])
    expect(named.map((found) => found?.kind)).toEqual(['living', 'bedroom'])
  })

  test('three names are cut twice, and a room with one name or none is left whole', () => {
    const rooms = findRooms(long)
    const three = labelPartitions(rooms, [
      label('hall', 4, 0.9, 1.6),
      label('kitchen', 10, 3.4, 1.6),
      label('bedroom', 10, 6.6, 1.6),
    ])
    expect(three).toHaveLength(2)
    expect(findRooms([...long, ...three])).toHaveLength(3)
    expect(labelPartitions(rooms, [label('living', 24, 4, 1.6)])).toEqual([])
    expect(labelPartitions(rooms, [])).toEqual([])
    // A balcony's name does not divide a room: its printed area is often halved.
    expect(
      labelPartitions(rooms, [label('living', 20, 3, 1.6), label('outside', 2, 7.5, 1.6)]),
    ).toEqual([])
    // Nor do labels standing on one spot, which cannot have a wall between them.
    expect(
      labelPartitions(rooms, [label('living', 12, 4, 1.6), label('bedroom', 12, 4.1, 1.7)]),
    ).toEqual([])
  })

  test('an L-shaped room is cut where its arms meet', () => {
    // 6 by 3 with an arm 3 wide going on another 3: 18 and 9 square metres of floor.
    const walls = [
      wall([0, 0], [6.2, 0]),
      wall([6.2, 0], [6.2, 3.2]),
      wall([3.2, 3.2], [6.2, 3.2]),
      wall([3.2, 3.2], [3.2, 6.2]),
      wall([0, 6.2], [3.2, 6.2]),
      wall([0, 0], [0, 6.2]),
    ]
    const rooms = findRooms(walls)
    expect(rooms).toHaveLength(1)
    const added = labelPartitions(rooms, [
      label('living', 18, 4, 1.6),
      label('kitchen', 9, 1.6, 4.7),
    ])
    expect(added).toHaveLength(1)
    expect(added[0]!.start[1]).toBe(added[0]!.end[1])
    expect(added[0]!.start[1]).toBeCloseTo(3.1, 0)
    const split = findRooms([...walls, ...added]).sort((a, b) => b.area - a.area)
    expect(split.map((room) => Math.round(room.area))).toEqual([18, 9])
  })

  test('a name left outside every room has the cracks closed wider until it is inside one', () => {
    // The right wall leaves half a metre open above the bottom one: the room is open to the outside.
    const open = [
      wall([0, 0], [8.2, 0]),
      wall([8.2, 0], [8.2, 2.5]),
      wall([0, 3.2], [8.2, 3.2]),
      wall([0, 0], [0, 3.2]),
    ]
    const find = (seal: number) => findRooms(open, 0.05, seal)
    expect(find(0.15)).toHaveLength(0)
    expect(labelSeal(find, [label('living', 24, 4, 1.6)])).toBe(0.25)
    // Walls that close are searched at the narrowest width, and with no names there is no call for more.
    expect(labelSeal((seal) => findRooms(long, 0.05, seal), [label('living', 24, 4, 1.6)])).toBe(
      0.15,
    )
    expect(labelSeal(find, [])).toBe(0.15)
  })

  test('the printed areas give the scale', () => {
    const rooms = findRooms(long)
    // Read a tenth too small in length: 24 square metres found where 29 are printed.
    expect(labelScale(rooms, [label('living', 29.04, 4, 1.6)])).toBeCloseTo(1.1, 2)
    expect(
      labelScale(rooms, [label('living', 16, 2, 1.6), label('bedroom', 13.04, 6.5, 1.6)]),
    ).toBeCloseTo(1.1, 2)
    // Nothing printed inside any room, nothing said; and a reading far out is not followed far.
    expect(labelScale(rooms, [label('living', 24, 40, 40)])).toBe(1)
    expect(labelScale(rooms, [label('living', 240, 4, 1.6)])).toBe(1.35)
  })

  test('a picture nobody measured is sized by its printed areas, and its missed wall put in', () => {
    // The long room drawn at 20 mm a pixel, 20 pixels in from the picture's corner. The reader
    // knows lengths only through the scale it is handed.
    const read: PlanReader = (by) =>
      long.map((drawn) => ({
        ...drawn,
        start: [(drawn.start[0] / 0.02 + 20) * by, (drawn.start[1] / 0.02 + 20) * by],
        end: [(drawn.end[0] / 0.02 + 20) * by, (drawn.end[1] / 0.02 + 20) * by],
        thickness: 10 * by,
      }))
    const [width, height] = [450, 200]
    const printed = [
      { kind: 'living', area: 16, x: 120 / width, y: 100 / height },
      { kind: 'bedroom', area: 8, x: 345 / width, y: 100 / height },
      { kind: 'outside', area: 3, x: 440 / width, y: 100 / height },
    ] as const
    expect(printedArea(printed)).toBe(24)
    const start = areaScale(read, 24, 420 * 170)
    expect(Math.abs(start.metersPerPixel / 0.02 - 1)).toBeLessThan(0.08)
    const plan = printedPlan(read, [...printed], width, height, start)
    expect(Math.abs(plan.metersPerPixel / 0.02 - 1)).toBeLessThan(0.03)
    expect(plan.walls).toHaveLength(4)
    expect(plan.added).toHaveLength(1)
    // Two thirds along the 8 metres of floor, which begin half a metre in.
    expect(plan.added[0]!.start[0] / plan.metersPerPixel).toBeGreaterThan(280)
    expect(plan.added[0]!.start[0] / plan.metersPerPixel).toBeLessThan(300)
    // A length someone measured is believed over the areas.
    const kept = printedPlan(
      read,
      [...printed],
      width,
      height,
      { metersPerPixel: 0.023, walls: read(0.023) },
      { measured: true },
    )
    expect(kept.metersPerPixel).toBe(0.023)
    expect(kept.added).toHaveLength(1)
  })
})
