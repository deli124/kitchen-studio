import { describe, expect, test } from 'bun:test'
import { fitsReading, readingSize } from './plan-print'
import { jpegSize, printReader, readPrint, withinDay } from './plan-print-server'

/** The first bytes of a JPEG of a given size: enough to say how large it is. */
const jpeg = (width: number, height: number) =>
  new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08,
    height >> 8, height & 255, width >> 8, width & 255,
    0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
  ]) // biome-ignore format: bytes

describe('reading the print on a plan', () => {
  test("is off without a key; the model, the effort and the day's limit can be set", () => {
    expect(printReader({})).toBeNull()
    expect(printReader({ ANTHROPIC_API_KEY: ' k ' })).toEqual({
      key: 'k',
      model: 'claude-opus-5-5',
      effort: 'medium',
      daily: 200,
    })
    expect(
      printReader({
        ANTHROPIC_API_KEY: 'k',
        PLAN_READER_MODEL: 'claude-haiku-5-5',
        PLAN_READER_EFFORT: 'low',
        PLAN_READER_DAILY: '5',
      }),
    ).toMatchObject({ model: 'claude-haiku-5-5', effort: 'low', daily: 5 })
    expect(printReader({ ANTHROPIC_API_KEY: 'k', PLAN_READER_EFFORT: 'max' })?.effort).toBe(
      'medium',
    )
  })

  test('no more are read in a day than the limit; the next day starts again', () => {
    const reader = { ...printReader({ ANTHROPIC_API_KEY: 'k', PLAN_READER_DAILY: '2' })! }
    const day = new Date('2031-03-04T10:00:00Z')
    expect([withinDay(reader, day), withinDay(reader, day), withinDay(reader, day)]).toEqual([
      true,
      true,
      false,
    ])
    expect(withinDay(reader, new Date('2031-03-05T00:00:01Z'))).toBe(true)
  })

  test('a picture is sent as large as is read whole, and no larger', () => {
    expect(jpegSize(jpeg(760, 476))).toEqual({ width: 760, height: 476 })
    expect(jpegSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull()
    // A small catalogue picture is enlarged three times; a phone photo is brought down.
    expect(readingSize(760, 476)).toEqual({ width: 2280, height: 1428 })
    for (const [w, h] of [
      [760, 476],
      [4000, 3000],
      [3000, 4000],
      [2400, 2400],
      [5000, 400],
    ] as const) {
      const sized = readingSize(w, h)
      expect(fitsReading(sized.width, sized.height)).toBe(true)
      expect(Math.abs(sized.width / sized.height - w / h)).toBeLessThan(0.02 * (w / h))
    }
    expect(fitsReading(2576, 2576)).toBe(false)
  })

  test('sends the picture and the model, gives the rooms back in parts of the picture', async () => {
    let seen: Record<string, unknown> | null = null
    const server = Bun.serve({
      port: 0,
      async fetch(request) {
        const body = (await request.json()) as Record<string, any>
        seen = {
          path: new URL(request.url).pathname,
          key: request.headers.get('authorization'),
          model: body.model,
          effort: body.output_config?.effort,
          format: body.output_config?.format?.type,
          image: body.messages[0].content[0].source.media_type,
          says: /1000 × 800 pixels/.test(body.messages[0].content[1].text),
        }
        return Response.json({
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: body.model,
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                rooms: [
                  { name: 'Спальня', kind: 'bedroom', area: 17.5, x: 250, y: 400 },
                  { name: 'С/у', kind: 'wet', area: 3.84, x: 900, y: 80 },
                  { name: 'Тех. помещение', kind: 'other', area: 2, x: 500, y: 700 },
                  { name: '3600', kind: 'other', area: 3600, x: 10, y: 10 },
                  { name: 'за краем', kind: 'hall', area: 5, x: 1200, y: 10 },
                ],
              }),
            },
          ],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 4800, output_tokens: 300 },
        })
      },
    })
    try {
      const reader = {
        ...printReader({ ANTHROPIC_API_KEY: 'k' })!,
        url: `http://localhost:${server.port}`,
      }
      const { labels, spent } = await readPrint(reader, jpeg(1000, 800))
      expect(spent).toEqual({ model: 'claude-opus-5-5', input: 4800, output: 300 })
      expect(seen!).toEqual({
        path: '/v1/messages',
        key: 'Bearer k',
        model: 'claude-opus-5-5',
        effort: 'medium',
        format: 'json_schema',
        image: 'image/jpeg',
        says: true,
      })
      expect(labels).toEqual([
        { name: 'Спальня', kind: 'bedroom', area: 17.5, x: 0.25, y: 0.5 },
        { name: 'С/у', kind: 'wet', area: 3.84, x: 0.9, y: 0.1 },
        { name: 'Тех. помещение', kind: '', area: 2, x: 0.5, y: 0.875 },
      ])
      await expect(readPrint(reader, jpeg(4000, 3000))).rejects.toThrow('picture_not_sized')
    } finally {
      server.stop(true)
    }
  })
})
