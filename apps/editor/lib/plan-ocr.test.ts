import { describe, expect, test } from 'bun:test'
import { boxesOf, cleanLine, decodeLines } from './plan-ocr'

describe('reading the print on a plan in the browser', () => {
  test('the detector marks text; each patch of it becomes one box, grown a little', () => {
    const [w, h] = [40, 20]
    const map = new Float32Array(w * h)
    // A word 10 by 4, and a speck too small to be text.
    for (let y = 5; y < 9; y++) for (let x = 5; x < 15; x++) map[y * w + x] = 0.9
    map[15 * w + 30] = 0.9
    const boxes = boxesOf(map, w, h)
    expect(boxes).toHaveLength(1)
    const [box] = boxes
    // Grown by area * 1.5 / perimeter = 40 * 1.5 / 28 on every side.
    const d = (10 * 4 * 1.5) / (2 * 14)
    expect(box!.x0).toBeCloseTo(5 - d, 6)
    expect(box!.x1).toBeCloseTo(15 + d, 6)
    expect(box!.y0).toBeCloseTo(5 - d, 6)
    // A faint patch is not text.
    const faint = new Float32Array(w * h).map((_, i) =>
      i % w > 2 && i % w < 12 && i < 6 * w ? 0.4 : 0,
    )
    expect(boxesOf(faint, w, h)).toHaveLength(0)
  })

  test("the reader's steps make a line: repeats and blanks dropped, a faint point put back", () => {
    const chars = ['', '1', '2', '9', ',', 'К', ' ']
    const step = (best: number, comma = 0) =>
      chars.map((_, k) => (k === best ? 0.9 : k === 4 ? comma : 0.01))
    // "1 1 _ 1 9" -> "119", with a comma half seen between the second 1 and the 9.
    const steps = [step(1), step(1), step(0), step(1), step(0, 0.2), step(3)]
    const [line] = decodeLines(chars, steps.flat(), steps.length, chars.length, 1)
    expect(line!.text).toBe('119')
    expect(line!.point).toEqual({ at: 2, p: expect.closeTo(0.2, 5) as unknown as number })
    expect(line!.score).toBeCloseTo(0.9, 5)
    // Words are not numbers: no point is looked for in them.
    const word = decodeLines(chars, [step(5), step(0)].flat(), 2, chars.length, 1)[0]!
    expect(word.text).toBe('К')
    expect(word.point).toBeNull()
  })

  test('Latin letters that look Cyrillic are made Cyrillic, but only in a Russian word', () => {
    expect(cleanLine('BАННАЯ 5,04')).toBe('ВАННАЯ 5,04')
    expect(cleanLine('C/у')).toBe('С/у')
    expect(cleanLine('Хоλλ')).toBe('Холл')
    expect(cleanLine('krisha.kz')).toBe('krisha.kz')
  })
})
