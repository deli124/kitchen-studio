import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'
import { fitsReading, type PlanPrint } from './plan-print'

/**
 * Reads what is printed on a floor plan: every room's name and area, and where the label stands.
 * A vision model does the reading, and each reading is paid for, so this is off until a key is
 * set, a picture larger than the model reads at full size is refused, and no more than a set
 * number are read in a day.
 */
export type PrintReader = {
  key: string
  model: string
  effort: 'low' | 'medium' | 'high'
  daily: number
  /** Another address for the API, for tests. */
  url?: string
}

const EFFORTS = ['low', 'medium', 'high'] as const

export function printReader(
  env: Record<string, string | undefined> = process.env,
): PrintReader | null {
  const key = env.ANTHROPIC_API_KEY?.trim()
  if (!key) return null
  const effort = EFFORTS.find((level) => level === env.PLAN_READER_EFFORT?.trim()) ?? 'medium'
  const daily = Number.parseInt(env.PLAN_READER_DAILY ?? '', 10)
  return {
    key,
    model: env.PLAN_READER_MODEL?.trim() || 'claude-opus-5-5',
    effort,
    daily: Number.isFinite(daily) && daily >= 0 ? daily : 200,
  }
}

let counted = { day: '', read: 0 }
/** Whether one more picture may be read today; counts it if so. */
export function withinDay(reader: PrintReader, now = new Date()): boolean {
  const day = now.toISOString().slice(0, 10)
  if (counted.day !== day) counted = { day, read: 0 }
  if (counted.read >= reader.daily) return false
  counted.read++
  return true
}

/** Width and height of a JPEG, from its header; null for anything else. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  for (let i = 2; i + 9 < bytes.length; ) {
    if (bytes[i] !== 0xff) return null
    const marker = bytes[i + 1]!
    const length = (bytes[i + 2]! << 8) | bytes[i + 3]!
    // The frame headers, all but the ones that are tables.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return {
        height: (bytes[i + 5]! << 8) | bytes[i + 6]!,
        width: (bytes[i + 7]! << 8) | bytes[i + 8]!,
      }
    if (length < 2) return null
    i += 2 + length
  }
  return null
}

const KINDS = [
  'kitchenLiving',
  'kitchen',
  'living',
  'bedroom',
  'wet',
  'store',
  'hall',
  'outside',
  'other',
] as const
const Rooms = z.object({
  rooms: z.array(
    z.object({
      name: z.string().describe('The name as printed, e.g. "Спальня", "С/у", "Кухня-гостиная"'),
      kind: z
        .enum(KINDS)
        .describe(
          "kitchenLiving: kitchen and living room in one. bedroom: also a child's room or a study. wet: bathroom, toilet, shower. store: wardrobe room, storage, laundry. hall: entry hall, corridor, lobby. outside: balcony, loggia, terrace. other: anything else.",
        ),
      area: z.number().describe('Floor area in square metres, as printed'),
      x: z
        .number()
        .describe("Pixels from the picture's left edge to the middle of the area number"),
      y: z.number().describe("Pixels from the picture's top edge to the middle of the area number"),
    }),
  ),
})

const TASK = `This is the floor plan of one flat, as a developer or an estate agent in Kazakhstan prints it. Inside each room stand its name and its floor area in square metres. Names are in Russian, Kazakh or English and are often shortened ("С/у", "Г/б", "Ван.", "К-Г").

List every room that has an area printed in it. The places you give are used to tell which walls each label stands between, so give the middle of the area number itself, in pixels of this picture.

Leave out what is not a room's own label: lengths of walls along the dimension lines, the flat's total and living areas, numbers in a table or legend beside the drawing, and floor or flat numbers. Where a balcony has two areas printed (the real one and one with a coefficient), give the first. If no areas are printed inside the rooms, give an empty list.`

/** The rooms printed on a plan's picture; none when nothing is printed or the model declines. */
export async function readPrint(
  reader: PrintReader,
  jpeg: Uint8Array,
): Promise<PlanPrint & { spent: { model: string; input: number; output: number } }> {
  const size = jpegSize(jpeg)
  if (!size || !fitsReading(size.width, size.height)) throw new Error('picture_not_sized')
  const client = new Anthropic({
    apiKey: reader.key,
    baseURL: reader.url,
    maxRetries: 1,
    timeout: 100_000,
  })
  const response = await client.messages.parse({
    model: reader.model,
    max_tokens: 16000,
    output_config: { effort: reader.effort, format: zodOutputFormat(Rooms) },
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: 'image/jpeg',
              data: Buffer.from(jpeg).toString('base64'),
            },
          },
          {
            type: 'text',
            text: `${TASK}\n\nThe picture is ${size.width} × ${size.height} pixels.`,
          },
        ],
      },
    ],
  })
  // What the reading cost, for the server's owner to see: these tokens are what is paid for.
  const spent = {
    model: response.model,
    input: response.usage.input_tokens,
    output: response.usage.output_tokens,
  }
  if (response.stop_reason === 'refusal' || !response.parsed_output) return { labels: [], spent }
  return {
    spent,
    labels: response.parsed_output.rooms
      .filter(
        (room) =>
          room.area >= 0.8 &&
          room.area <= 300 &&
          room.x >= 0 &&
          room.x <= size.width &&
          room.y >= 0 &&
          room.y <= size.height,
      )
      .slice(0, 40)
      .map((room) => ({
        name: room.name.slice(0, 60),
        kind: room.kind === 'other' ? '' : room.kind,
        area: Math.round(room.area * 100) / 100,
        x: Math.round((room.x / size.width) * 10000) / 10000,
        y: Math.round((room.y / size.height) * 10000) / 10000,
      })),
  }
}
