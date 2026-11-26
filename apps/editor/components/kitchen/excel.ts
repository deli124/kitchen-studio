import type { Quote } from '@kitchen/quote'
import type { Cell, SheetData } from 'write-excel-file/browser'

type Words = {
  line: (key: string) => string
  unit: (unit: string) => string
  group: (group: string) => string
  kind: (kind: string) => string
  board: (group: 'carcass' | 'drawer' | 'back' | 'front') => string
  head: { item: string; qty: string; unit: string; amount: string; total: string; discount: string }
  parts: string[]
  sheets: { quote: string; parts: string }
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

export function quoteSheets(
  quote: Quote,
  words: Words,
): { data: SheetData; sheet: string; columns: { width: number }[] }[] {
  const rows: SheetData = [
    [head(words.head.item), head(words.head.qty), head(words.head.unit), head(words.head.amount)],
  ]
  for (const group of ['boards', 'fronts', 'worktop', 'hardware', 'services', 'works']) {
    const lines = quote.lines.filter((line) => line.group === group)
    if (lines.length === 0) continue
    rows.push([
      head(words.group(group)),
      null,
      null,
      {
        ...(number(
          lines.reduce((s, l) => s + l.price, 0),
          '#,##0',
        ) as object),
        fontWeight: 'bold',
      } as Cell,
    ])
    for (const line of lines)
      rows.push([
        text(
          `${words.line(line.key)}${line.name ? `: ${line.name}` : ''}${line.thickness ? ` ${line.thickness}` : ''}${line.rooms ? ` (${line.rooms.join(', ')})` : ''}`,
        ),
        number(line.qty),
        text(words.unit(line.unit)),
        number(line.price, '#,##0'),
      ])
  }
  if (quote.discount > 0)
    rows.push([text(words.head.discount), null, null, number(-quote.discount, '#,##0')])
  rows.push([
    head(words.head.total),
    null,
    null,
    { ...(number(quote.total, '#,##0') as object), fontWeight: 'bold' } as Cell,
  ])

  const parts: SheetData = [words.parts.map(head)]
  for (const p of quote.takeoff.parts)
    parts.push([
      text(p.moduleLabel),
      text(words.kind(p.kind)),
      text(words.board(p.group)),
      ...[p.length, p.width, p.thickness, p.qty, p.edgeLong, p.edgeShort].map((n) => number(n)),
    ])
  return [
    {
      data: rows,
      sheet: words.sheets.quote,
      columns: [{ width: 42 }, { width: 10 }, { width: 10 }, { width: 14 }],
    },
    {
      data: parts,
      sheet: words.sheets.parts,
      columns: [10, 22, 18, 10, 10, 10, 8, 12, 12].map((width) => ({ width })),
    },
  ]
}

export async function downloadExcel(name: string, sheets: ReturnType<typeof quoteSheets>) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  await writeXlsxFile(sheets as never).toFile(name)
}
