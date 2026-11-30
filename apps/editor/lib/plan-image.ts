import type { RoomKind } from '@kitchen/quote/home-plans'
import { drawingBounds, type PlacedText } from '@kitchen/quote/plan-dimensions'
import {
  areaScale,
  labelUse,
  type PrintedLabel,
  printedArea,
  printedPlan,
} from '@kitchen/quote/plan-labels'
import { drawnExtent, onLight, readPlan, withoutWords } from '@kitchen/quote/plan-read'
import type { TracedWall } from '@kitchen/quote/plan-trace'
import { printWords } from '@kitchen/quote/print-words'
import { bridgeGaps, splitCrossings, squareJoins } from '@kitchen/quote/room-finder'
import { type GuideNode, generateId } from '@pascal-app/core'
import { createPlanOcr, type Ort, type PlanOcr, readPlanWords } from './plan-ocr'
import { type PlanPrint, readingSize } from './plan-print'

/** Wide enough to read a wall by, small enough to store and to trace in a moment. */
const STORED_SIDE = 2400
const TRACED_SIDE = 1600
/** Width of a plan picture at scale 1; see the guide renderer. */
const GUIDE_WIDTH = 10

type Size = { width: number; height: number }
const within =
  (side: number) =>
  ({ width, height }: Size): Size => {
    const scale = Math.min(1, side / Math.max(width, height))
    return {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
    }
  }

async function draw(source: Blob, sized: (picture: Size) => Size) {
  const bitmap = await createImageBitmap(source)
  const canvas = document.createElement('canvas')
  Object.assign(canvas, sized(bitmap))
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  // A transparent drawing is drawn on paper.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return { canvas, context }
}

const jpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('No picture'))),
      'image/jpeg',
      quality,
    ),
  )

export async function planJpeg(file: Blob): Promise<Blob> {
  return jpeg((await draw(file, within(STORED_SIDE))).canvas, 0.86)
}

/** Where the reader's runtime and models are served from: the app's own files, nothing outside. */
const OCR = '/ocr/'
/** The longest side a picture is read at: the detector enlarges small ones itself, up to this. */
const READ_SIDE = 2560
let reader: Promise<PlanOcr> | null = null

/**
 * The browser's own reader, loaded the first time a plan is read (28 MB, then cached by the
 * browser) and kept for the page. One thread: the page is not cross-origin isolated.
 */
function localReader(): Promise<PlanOcr> {
  reader ??= (async () => {
    const url = `${OCR}ort.wasm.min.mjs`
    const ort = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)) as Ort & {
      env: { wasm: { wasmPaths: string; numThreads: number }; logLevel: string }
    }
    ort.env.wasm.wasmPaths = OCR
    ort.env.wasm.numThreads = 1
    // The converted models carry unused weights the runtime reports as it drops them: not faults.
    ort.env.logLevel = 'error'
    const get = async (name: string) => {
      const response = await fetch(`${OCR}${name}`)
      if (!response.ok) throw new Error(`${name}: ${response.status}`)
      return response
    }
    const [det, rec, dict] = await Promise.all([
      get('ppocrv5-mobile-det.onnx').then(async (r) => new Uint8Array(await r.arrayBuffer())),
      get('ppocrv5-mobile-cyrillic-rec.onnx').then(
        async (r) => new Uint8Array(await r.arrayBuffer()),
      ),
      get('ppocrv5-cyrillic-dict.txt').then((r) => r.text()),
    ])
    return createPlanOcr(ort, det, rec, dict, {
      executionProviders: ['wasm'],
      logSeverityLevel: 3,
    })
  })()
  reader.catch(() => {
    reader = null
  })
  return reader
}

/**
 * What is printed on the picture, read in the browser: nothing leaves the page, nothing is paid.
 * The rooms' names and areas, and every line of text with where it stands, for the lengths
 * written on dimension lines.
 */
async function readHere(picture: Blob): Promise<PlanReading> {
  const ocr = await localReader()
  const { canvas, context } = await draw(picture, within(READ_SIDE))
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  const words = await readPlanWords(ocr, pixels)
  return { labels: printWords(words), words }
}

/** The same from the paid reading model, where the server has one set up; none otherwise. */
async function readOnServer(picture: Blob): Promise<PlanPrint['labels']> {
  const asked = await fetch('/api/kitchen/plan-print', { cache: 'no-store' })
  if (!asked.ok || !((await asked.json()) as { available?: boolean }).available) return []
  const { canvas } = await draw(picture, ({ width, height }) => readingSize(width, height))
  const response = await fetch('/api/kitchen/plan-print', {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg' },
    body: await jpeg(canvas, 0.9),
  })
  if (!response.ok) return []
  return ((await response.json()) as Partial<PlanPrint>).labels ?? []
}

const indoors = (labels: PlanPrint['labels']) =>
  labels.filter((label) => label.kind !== 'outside').length

/**
 * The rooms printed on a plan's picture: names, areas and where each label stands. Read in the
 * browser first, for nothing. Only where that finds fewer than two rooms, and the server has the
 * paid model set up, is the picture sent there. None when neither reads anything: the plan is then
 * read by its lines alone, as it always could be.
 */
export type PlanReading = { labels: PlanPrint['labels']; words: PlacedText[] }
export async function planPrint(picture: Blob): Promise<PlanReading> {
  let here: PlanReading = { labels: [], words: [] }
  try {
    here = await readHere(picture)
    if (indoors(here.labels) >= 2) return here
  } catch (error) {
    console.error('[plan-print] local', error)
  }
  try {
    const paid = await readOnServer(picture)
    return indoors(paid) > indoors(here.labels) ? { labels: paid, words: here.words } : here
  } catch (error) {
    console.error('[plan-print]', error)
    return here
  }
}

/**
 * The picture cut down to the drawing on it, when a good part of it is something else: the status
 * bar, the file's name and the grey margins of a screenshot taken on a phone. The same picture
 * back when it is framed tight already, or cannot be read.
 */
export async function cropToDrawing(picture: Blob): Promise<Blob> {
  try {
    const { canvas, context } = await draw(picture, within(TRACED_SIDE))
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
    const gray = new Uint8Array(canvas.width * canvas.height)
    for (let i = 0; i < gray.length; i++)
      gray[i] = data[i * 4]! * 0.299 + data[i * 4 + 1]! * 0.587 + data[i * 4 + 2]! * 0.114
    const bounds = drawingBounds(gray, canvas.width, canvas.height)
    if (!bounds) return picture
    const bitmap = await createImageBitmap(picture)
    const k = bitmap.width / canvas.width
    const [x, y] = [Math.round(bounds.x0 * k), Math.round(bounds.y0 * k)]
    const out = document.createElement('canvas')
    out.width = Math.round((bounds.x1 - bounds.x0) * k)
    out.height = Math.round((bounds.y1 - bounds.y0) * k)
    const pen = out.getContext('2d')!
    pen.fillStyle = '#fff'
    pen.fillRect(0, 0, out.width, out.height)
    pen.drawImage(bitmap, x, y, out.width, out.height, 0, 0, out.width, out.height)
    bitmap.close()
    return await new Promise<Blob>((resolve, reject) =>
      out.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No picture'))), 'image/png'),
    )
  } catch (error) {
    console.error('[plan] crop', error)
    return picture
  }
}

export type GrayPlan = { gray: Uint8Array; width: number; height: number }

/**
 * The plan with the words its print was read for taken out, for its walls to be read: names,
 * areas and watermarks drawn as dark as walls are otherwise read as bits of wall.
 */
export function wordless(plan: GrayPlan, words: readonly PlacedText[]): GrayPlan {
  if (words.length === 0) return plan
  return { ...plan, gray: withoutWords(plan.gray, plan.width, plan.height, words) }
}

export async function planGray(picture: Blob): Promise<GrayPlan> {
  const { canvas, context } = await draw(picture, within(TRACED_SIDE))
  const { width, height } = canvas
  const { data } = context.getImageData(0, 0, width, height)
  const gray = new Uint8Array(width * height)
  for (let i = 0; i < gray.length; i++)
    gray[i] = data[i * 4]! * 0.299 + data[i * 4 + 1]! * 0.587 + data[i * 4 + 2]! * 0.114
  // Light walls on a dark ground turned round here, once: the words are then taken out, the
  // drawing's extent measured and the dimension lines read on dark lines on paper, as for any plan.
  return { gray: onLight(gray), width, height }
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
  return squareJoins(bridgeGaps(readPlan(gray, width, height, metersPerPixel, shade)))
}

/** A room as its label says: what it is for, how large, and where the label stands. */
export type PrintedRoom = { use: RoomKind | null; area: number; at: [number, number] }
/** A plan read with its print: its scale, its walls, the walls the print says were missed, its rooms. */
export type PrintedWalls = {
  metersPerPixel: number
  walls: TracedWall[]
  added: TracedWall[]
  rooms: PrintedRoom[]
}

/**
 * The walls of a plan's picture read together with what is printed on it. With no scale given
 * (`measured` null) the printed areas give it, so nothing has to be measured by hand; with one,
 * it is kept. Nothing when too little is printed to go by, or no flat comes of it.
 */
export function printedWalls(
  { gray, width, height }: GrayPlan,
  print: PrintedLabel[],
  shade: number,
  measured: number | null,
): PrintedWalls | null {
  const area = printedArea(print)
  if (print.filter((label) => label.kind !== 'outside').length < 2 || area < 10) return null
  const read = (metersPerPixel: number) => readPlan(gray, width, height, metersPerPixel, shade)
  const start =
    measured === null
      ? areaScale(read, area, drawnExtent(gray, width, height))
      : { metersPerPixel: measured, walls: bridgeGaps(read(measured)) }
  const { metersPerPixel, walls, added, labels } = printedPlan(read, print, width, height, start, {
    measured: measured !== null,
  })
  if (!Number.isFinite(metersPerPixel) || walls.length < 4) return null
  return {
    metersPerPixel,
    walls,
    added,
    rooms: labels.map((label) => ({ use: labelUse(label), area: label.area, at: label.at })),
  }
}

/** What each room found between the walls is for, where exactly one label stands in it. */
export function roomUses(
  zones: { id: string; polygon: [number, number][] }[],
  rooms: Pick<PrintedRoom, 'use' | 'at'>[],
): Record<string, RoomKind> {
  const inside = (polygon: [number, number][], [x, z]: [number, number]) => {
    let odd = false
    for (let i = 0; i < polygon.length; i++) {
      const [ax, az] = polygon[i]!
      const [bx, bz] = polygon[(i + 1) % polygon.length]!
      if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) odd = !odd
    }
    return odd
  }
  const uses: Record<string, RoomKind> = {}
  for (const zone of zones) {
    const own = rooms.filter((room) => inside(zone.polygon, room.at))
    if (own.length === 1 && own[0]!.use) uses[zone.id] = own[0]!.use
  }
  return uses
}

/**
 * Walls, doors and windows of a plan picture, where that picture lies on the floor; `added` are
 * walls the print says were missed, in the plan's own metres. `onFloor` places anything else.
 */
export function tracedNodes(
  guide: Pick<GuideNode, 'position' | 'rotation' | 'scale'>,
  plan: GrayPlan,
  ceiling: number,
  shade: number,
  added: TracedWall[] = [],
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
  return {
    ...planNodes([...pictureWalls(plan, metersPerPixel, shade), ...added], onFloor, ceiling),
    onFloor,
  }
}

/**
 * Walls with their doors and windows as the scene keeps them, from walls measured on a plan:
 * `onFloor` says where a point of the plan lies on the floor.
 */
export function planNodes(
  read: TracedWall[],
  onFloor: (point: [number, number]) => [number, number],
  ceiling: number,
) {
  // Walls drawn across each other are cut where they cross: the editor closes rooms only where
  // walls meet end to end or end on side.
  const traced = splitCrossings(read)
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
