import type { Cell, SheetData } from 'write-excel-file/browser'
import type { downloadExcel } from './excel'

/** One row of an order as printed: what it is, of what, how much, and (for the owner) at what. */
export type SheetRow = {
  item: string
  spec: string
  qty: number
  unit: string
  unitCost: number | null
  cost: number | null
}

const head = (value: string): Cell => ({
  value,
  type: String,
  fontWeight: 'bold',
  backgroundColor: '#F3EEE4',
})
// A cell that starts with = + - or @ would be read as a formula by some programs.
const text = (value: string): Cell => ({
  value: /^[=+\-@]/.test(value) ? `'${value}` : value,
  type: String,
})
const number = (value: number, format = '#,##0.##'): Cell => ({ value, type: Number, format })

/** The order as one sheet; without prices the two money columns are left out. */
export function purchaseSheet(
  rows: SheetRow[],
  words: {
    sheet: string
    title: string
    head: { item: string; spec: string; qty: string; unit: string; unitCost: string; cost: string }
    total: string
  },
  total: number | null,
): Parameters<typeof downloadExcel>[1] {
  const prices = total !== null
  const data: SheetData = [
    [text(words.title)],
    [
      head(words.head.item),
      head(words.head.spec),
      head(words.head.qty),
      head(words.head.unit),
      ...(prices ? [head(words.head.unitCost), head(words.head.cost)] : []),
    ],
    ...rows.map((row) => [
      text(row.item),
      text(row.spec),
      number(row.qty),
      text(row.unit),
      ...(prices ? [number(row.unitCost ?? 0), number(row.cost ?? 0, '#,##0')] : []),
    ]),
  ]
  if (prices)
    data.push([
      head(words.total),
      null,
      null,
      null,
      null,
      { ...(number(total, '#,##0') as object), fontWeight: 'bold' } as Cell,
    ])
  return [
    {
      data,
      sheet: words.sheet.slice(0, 31),
      columns: [28, 36, 10, 8, 12, 14].slice(0, prices ? 6 : 4).map((width) => ({ width })),
    },
  ]
}
