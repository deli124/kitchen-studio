import { describe, expect, test } from 'bun:test'
import { translate } from './messages'
import { SAMPLE_PRICE_BOOK } from './price-book'
import { importPrices, parsePrice, priceRows } from './price-sheet'
import { WORK_KEYS, WORK_UNITS } from './work-keys'
import { readXlsx } from './xlsx-read'

const book = SAMPLE_PRICE_BOOK
const table = (rows = priceRows(book, (key) => key, 'ru')) => [
  ['Код', 'Название', 'Ед.', 'Цена', 'Марка'],
  ...rows.map((r) => [r.code, r.name, r.unit, String(r.price), r.brand]),
]

describe('price table', () => {
  test('an untouched table changes nothing', () => {
    const result = importPrices(book, table(), 'ru')
    expect(result.changes).toEqual([])
    expect(result.problems).toEqual([])
    expect(result.book).toEqual(book)
  })

  test('covers every price in the book', () => {
    const rows = priceRows(book, (key) => key, 'ru').map((r) => r.code)
    expect(new Set(rows).size).toBe(rows.length)
    for (const key of Object.keys(book.hardware)) expect(rows).toContain(`hardware.${key}`)
    for (const key of Object.keys(book.accessories)) expect(rows).toContain(`accessories.${key}`)
    for (const key of Object.keys(book.services)) expect(rows).toContain(`services.${key}`)
    for (const key of Object.keys(book.works)) expect(rows).toContain(`works.${key}`)
  })

  test('changed prices, brands, names and new materials come in', () => {
    const cells = table()
    const edit = (code: string, column: number, value: string) => {
      cells.find((row) => row[0] === code)![column] = value
    }
    edit('hardware.hinge', 3, '1 250,50')
    edit('hardware.hinge', 4, 'Blum CLIP top')
    edit('sheet.16', 3, '31 000 ₸')
    edit('front.ldsp', 1, 'Egger 16')
    cells.push(['front.new', 'Kronospan', '', '12000', ''], ['sheet.22', '', '', '40000', ''])
    const { book: next, changes, problems } = importPrices(book, cells, 'ru')
    expect(problems).toEqual([])
    expect(next.hardware.hinge).toBe(1250.5)
    expect(next.brands.hinge).toBe('Blum CLIP top')
    expect(next.carcassSheets.find((s) => s.thickness === 16)!.price).toBe(31_000)
    expect(next.carcassSheets.find((s) => s.thickness === 22)!.price).toBe(40_000)
    expect(next.fronts.find((f) => f.id === 'ldsp')!.names.ru).toBe('Egger 16')
    expect(next.fronts.at(-1)).toMatchObject({ perM2: 12_000, names: { kk: 'Kronospan' } })
    expect(changes).toHaveLength(6)
    expect(book.hardware.hinge).toBe(600)
  })

  test('bad rows are named and the rest still comes in', () => {
    const { book: next, problems } = importPrices(
      book,
      [
        ['note'],
        ['Code', 'Name', 'Price'],
        ['hardware.hinge', '', '700'],
        ['hardware.knob', '', 'abc'],
        ['hardware.__proto__', '', '5'],
        ['nothing.here', '', '5'],
        ['', 'Loose row', '5'],
        [],
      ],
      'ru',
    )
    expect(next.hardware.hinge).toBe(700)
    expect(next.brands).toEqual(book.brands)
    expect(problems.map((p) => p.row)).toEqual([4, 5, 6, 7])
    expect(importPrices(book, [['a', 'b']], 'ru').problems[0]!.text).toBe('head')
    expect(
      importPrices(
        book,
        [
          ['code', 'price'],
          ['hardware.hinge', '99999999999'],
        ],
        'ru',
      ).changes,
    ).toEqual([])
  })

  test("the builders' rates go out with their units and come back by code", () => {
    const rows = priceRows(book, (key) => key, 'ru')
    for (const key of WORK_KEYS)
      expect(rows.find((r) => r.code === `works.${key}`)).toEqual({
        code: `works.${key}`,
        name: `w_${key}`,
        unit: WORK_UNITS[key],
        price: book.works[key],
        brand: '',
      })
    expect(rows.find((r) => r.code === 'works.floorTile')!.unit).toBe('m2')
    expect(rows.find((r) => r.code === 'works.cable25')!.unit).toBe('m')
    expect(rows.find((r) => r.code === 'works.breaker')!.unit).toBe('pcs')
    const cells = table(rows)
    cells.find((row) => row[0] === 'works.pipeHot')![3] = '3 150'
    cells.find((row) => row[0] === 'works.doorInstall')![1] = 'Дверь под ключ'
    cells.find((row) => row[0] === 'works.doorInstall')![3] = '21000'
    const { book: next, changes, problems } = importPrices(book, cells, 'ru')
    expect(problems).toEqual([])
    expect(next.works).toEqual({ ...book.works, pipeHot: 3150, doorInstall: 21_000 })
    expect(changes).toEqual([
      { name: 'w_pipeHot', before: String(book.works.pipeHot), after: '3150' },
      { name: 'Дверь под ключ', before: String(book.works.doorInstall), after: '21000' },
    ])
    // Out and back in again: nothing more changes.
    const again = importPrices(next, table(priceRows(next, (key) => key, 'ru')), 'ru')
    expect(again.changes).toEqual([])
    expect(again.book).toEqual(next)
    // A rate that is not one: named, and the rest still comes in.
    const bad = importPrices(
      book,
      [
        ['code', 'price'],
        ['works.nothing', '5'],
        ['works.__proto__', '5'],
        ['works.ceiling', '6000'],
      ],
      'ru',
    )
    expect(bad.problems.map((p) => p.text)).toEqual(['works.nothing', 'works.__proto__'])
    expect(bad.book.works.ceiling).toBe(6000)
  })

  test('a table saved before the rates were in it leaves them as they are', () => {
    const shop = { ...book, works: { ...book.works, wallPaint: 5_200, panel: 52_000 } }
    const old = table(
      priceRows(shop, (key) => key, 'ru').filter((r) => !r.code.startsWith('works.')),
    )
    old.find((row) => row[0] === 'hardware.hinge')![3] = '650'
    const { book: next, changes, problems } = importPrices(shop, old, 'ru')
    expect(problems).toEqual([])
    expect(changes).toHaveLength(1)
    expect(next.hardware.hinge).toBe(650)
    expect(next.works).toEqual(shop.works)
  })

  test('reads numbers the way people write them', () => {
    for (const [text, value] of [
      ['45000', 45000],
      ['45 000', 45000],
      ['45 000,5', 45000.5],
      ['45.000,50', 45000.5],
      ['45,000.50', 45000.5],
      ['45,000', 45000],
      ["45'000", 45000],
      ['0', 0],
      ['', null],
      ['-5', null],
      ['1.2.3', null],
    ] as const)
      expect(parsePrice(text)).toBe(value)
  })
})

test('the table the app writes is understood in every language', () => {
  for (const lang of ['ru', 'kk', 'zh', 'en'] as const) {
    const t = (key: 'xl_code' | 'item' | 'unit' | 'xl_price' | 'brand') => translate(lang, key)
    const cells = [
      [t('xl_code'), t('item'), t('unit'), t('xl_price'), t('brand')],
      ['hardware.hinge', 'x', 'y', '777', 'Blum'],
      ['front.new', 'Egger', '', '9', ''],
    ]
    const { book: next, problems } = importPrices(book, cells, lang)
    expect(problems).toEqual([])
    expect([next.hardware.hinge, next.brands.hinge]).toEqual([777, 'Blum'])
    expect(next.fronts.at(-1)!.names[lang]).toBe('Egger')
  }
})

describe('xlsx', () => {
  test('reads back what the app writes', async () => {
    const { default: write } = await import('write-excel-file/node')
    const data = [
      [{ value: 'Код' }, { value: 'Цена' }, { value: 'A & <b> "c"' }],
      [{ value: 'hardware.hinge' }, { value: 1250.5, type: Number }, null],
      [null, null, { value: 'дальше' }],
    ]
    const buffer = await (await write(data as never)).toBuffer()
    expect(await readXlsx(new Uint8Array(buffer))).toEqual([
      ['Код', 'Цена', 'A & <b> "c"'],
      ['hardware.hinge', '1250.5'],
      ['', '', 'дальше'],
    ])
  })

  test('anything else is refused', async () => {
    for (const bytes of [new Uint8Array(0), new Uint8Array(500).fill(80)])
      expect(readXlsx(bytes)).rejects.toThrow('not_xlsx')
  })
})
