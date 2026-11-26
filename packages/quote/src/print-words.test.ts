import { describe, expect, test } from 'bun:test'
import { type PrintWord, printCoversFlat, printKind, printWords } from './print-words'

const word = (text: string, x: number, y: number, w = 0.08, h = 0.03): PrintWord => ({
  text,
  x,
  y,
  w,
  h,
})

describe('the rooms printed on a plan, from the words read off it', () => {
  test('a name says what the room is, in Russian and Kazakh, misread letters and all', () => {
    expect(printKind('Кухня-гостиная')).toBe('kitchenLiving')
    expect(printKind('КУХНЯ')).toBe('kitchen')
    expect(printKind('Ас бөлме')).toBe('kitchen')
    expect(printKind('Спольня')).toBe('bedroom')
    expect(printKind('Жатын бөлме')).toBe('bedroom')
    expect(printKind('С/у')).toBe('wet')
    expect(printKind('Су')).toBe('wet')
    expect(printKind('Хопл')).toBe('hall')
    expect(printKind('поджИя')).toBe('outside')
    expect(printKind('Гардеробная')).toBe('store')
    // "су" alone is a bathroom, not the letters inside another word.
    expect(printKind('Сушилка')).toBe('')
    expect(printKind('krisha.kz')).toBe('')
  })

  test('a number takes the name over it or before it on its line, and stands where the number is', () => {
    const labels = printWords([
      word('Кухня', 0.3, 0.12),
      word('11,9', 0.31, 0.155),
      word('Спальня 11.8', 0.6, 0.3, 0.12),
      // A length on a wall and a total: numbers with no name are left out.
      word('3,60', 0.05, 0.9),
      word('Общая площадь', 0.7, 0.95, 0.15),
      word('Лоджия', 0.8, 0.6),
      word('3,74', 0.8, 0.635),
    ])
    expect(labels).toEqual([
      { name: 'Кухня', kind: 'kitchen', area: 11.9, x: 0.35, y: 0.17 },
      { name: 'Спальня', kind: 'bedroom', area: 11.8, x: 0.66, y: 0.315 },
      { name: 'Лоджия', kind: 'outside', area: 3.74, x: 0.84, y: 0.65 },
    ])
  })

  test('a name goes to the nearest number below it, never to one above or far aside', () => {
    const labels = printWords([
      word('Ванная', 0.2, 0.5),
      word('4,1', 0.21, 0.54),
      word('5,2', 0.21, 0.44),
      word('Коридор', 0.6, 0.5),
      word('9,3', 0.9, 0.54),
    ])
    expect(labels.map((label) => [label.name, label.area])).toEqual([['Ванная', 4.1]])
  })

  test('a room too small to be one is not taken for a room', () => {
    expect(printWords([word('С/у 0,5', 0.2, 0.2)])).toEqual([])
  })

  test('the rooms read come to the flat, or the plan cannot be held to them', () => {
    const labels = printWords([
      word('Кухня 10,0', 0.1, 0.1),
      word('Спальня 14,0', 0.5, 0.1),
      word('Ванная 4,0', 0.1, 0.5),
      word('Лоджия 3,0', 0.5, 0.5),
    ])
    expect(labels).toHaveLength(4)
    expect(printCoversFlat(labels, 30)).toBe(true)
    // Rooms missing: they come to half the flat.
    expect(printCoversFlat(labels, 56)).toBe(false)
    expect(printCoversFlat(labels.slice(0, 2), 24)).toBe(false)
  })
})
