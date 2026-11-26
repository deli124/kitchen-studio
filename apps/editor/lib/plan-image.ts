import { readPlan } from '@kitchen/quote/plan-read'
import type { TracedWall } from '@kitchen/quote/plan-trace'
import { bridgeGaps } from '@kitchen/quote/room-finder'
import { type GuideNode, generateId } from '@pascal-app/core'

/** Wide enough to read a wall by, small enough to store and to trace in a moment. */
const STORED_SIDE = 2400
const TRACED_SIDE = 1600
/** Width of a plan picture at scale 1; see the guide renderer. */
const GUIDE_WIDTH = 10

async function draw(source: Blob, side: number) {
  const bitmap = await createImageBitmap(source)
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  // A transparent drawing is drawn on paper.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return { canvas, context }
}

export async function planJpeg(file: Blob): Promise<Blob> {
  const { canvas } = await draw(file, STORED_SIDE)
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('No picture'))),
      'image/jpeg',
      0.86,
    ),
  )
}

export type GrayPlan = { gray: Uint8Array; width: number; height: number }

export async function planGray(picture: Blob): Promise<GrayPlan> {
  const { canvas, context } = await draw(picture, TRACED_SIDE)
  const { width, height } = canvas
  const { data } = context.getImageData(0, 0, width, height)
  const gray = new Uint8Array(width * height)
  for (let i = 0; i < gray.length; i++)
    gray[i] = data[i * 4]! * 0.299 + data[i * 4 + 1]! * 0.587 + data[i * 4 + 2]! * 0.114
  return { gray, width, height }
}

/** Where the picture lies and how big it is, once a length on it is known. */
export function placedPlan({
  plan,
  metersPerPixel,
  mark,
  length,
}: {
  plan: GrayPlan
  metersPerPixel: number
  mark: [{ x: number; y: number }, { x: number; y: number }]
  length: number
}) {
  const onFloor = ({ x, y }: { x: number; y: number }): [number, number] => [
    (x - plan.width / 2) * metersPerPixel,
    (y - plan.height / 2) * metersPerPixel,
  ]
  return {
    position: [0, 0, 0] as [number, number, number],
    rotation: [0, 0, 0] as [number, number, number],
    scale: (plan.width * metersPerPixel) / GUIDE_WIDTH,
    scaleReference: {
      start: onFloor(mark[0]),
      end: onFloor(mark[1]),
      realLengthMeters: length,
      measuredLengthUnits: length,
      metersPerUnit: 1,
      label: '',
    },
  }
}

/**
 * The walls of a plan's picture, as the dialog shows them and as they are then built: thick bars,
 * hollow walls and thin partitions alike, and walls on one line joined across the windows and
 * doors a picture leaves open, so that the rooms between them close.
 */
export function pictureWalls(
  { gray, width, height }: GrayPlan,
  metersPerPixel: number,
  shade: number,
): TracedWall[] {
  return bridgeGaps(readPlan(gray, width, height, metersPerPixel, shade))
}

/** Walls, doors and windows of a plan picture, where that picture lies on the floor. */
export function tracedNodes(
  guide: Pick<GuideNode, 'position' | 'rotation' | 'scale'>,
  plan: GrayPlan,
  ceiling: number,
  shade: number,
) {
  const { width, height } = plan
  const metersPerPixel = (GUIDE_WIDTH * guide.scale) / width
  const angle = guide.rotation[1]
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const onFloor = ([x, y]: [number, number]): [number, number] => {
    const dx = x - (width * metersPerPixel) / 2
    const dz = y - (height * metersPerPixel) / 2
    const round = (n: number) => Math.round(n * 1000) / 1000
    return [
      round(guide.position[0] + dx * cos + dz * sin),
      round(guide.position[2] - dx * sin + dz * cos),
    ]
  }
  return planNodes(pictureWalls(plan, metersPerPixel, shade), onFloor, ceiling)
}

/**
 * Walls with their doors and windows as the scene keeps them, from walls measured on a plan:
 * `onFloor` says where a point of the plan lies on the floor.
 */
export function planNodes(
  traced: TracedWall[],
  onFloor: (point: [number, number]) => [number, number],
  ceiling: number,
) {
  const walls = traced.map((wall) => ({
    id: generateId('wall'),
    start: onFloor(wall.start),
    end: onFloor(wall.end),
    thickness: Math.max(0.05, wall.thickness),
    height: ceiling,
  }))
  const openings = traced.flatMap((wall, i) =>
    wall.openings.map(({ kind, at, width: size }) => {
      const opening = {
        kind,
        wallId: walls[i]!.id,
        width: Math.round(size * 100) / 100,
      }
      return kind === 'door'
        ? { ...opening, position: [at, 1.025, 0] as [number, number, number], height: 2.05 }
        : { ...opening, position: [at, 1.55, 0] as [number, number, number], height: 1.4 }
    }),
  )
  return { walls, openings }
}
