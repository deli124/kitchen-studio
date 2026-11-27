import { type PriceBook, PriceBookSchema } from './price-book'
import type { Lang } from './types'
import { WORK_KEYS, WORK_UNITS } from './work-keys'

/** A price list as a table: one row a price, found again by its code. */
export type PriceRow = { code: string; name: string; unit: string; price: number; brand: string }

const GROUPS = ['hardware', 'accessories', 'services'] as const
/** Prices that stand on their own in the book. */
const SINGLES = ['backSheetPrice', 'edgeThinPerM', 'glassDoorPerM2', 'plinthPerM'] as const

const UNITS: Partial<Record<string, string>> = {
  backSheetPrice: 'sheet',
  edgeThinPerM: 'm',
  glassDoorPerM2: 'm2',
  plinthPerM: 'm',
  hangingRail: 'm',
  slidingTrackPerM: 'm',
  slidingMirrorPerM2: 'm2',
  installPercent: 'percent',
  cuttingPerSheet: 'sheet',
}

export function priceRows(book: PriceBook, label: (key: string) => string, lang: Lang): PriceRow[] {
  const row = (code: string, key: string, unit: string, price: number): PriceRow => ({
    code,
    name: label(key),
    unit,
    price,
    brand: book.brands[key] ?? '',
  })
  return [
    ...book.carcassSheets.map((s) => ({
      ...row(`sheet.${s.thickness}`, 'carcassSheet', 'sheet', s.price),
      name: `${label('carcassSheet')} ${s.thickness}`,
    })),
    ...SINGLES.map((key) => row(key, key, UNITS[key] ?? 'pcs', book[key])),
    ...book.fronts.map((f) => ({
      ...row(`front.${f.id}`, f.id, 'm2', f.perM2),
      name: f.names[lang],
    })),
    ...book.worktops.map((w) => ({
      ...row(`worktop.${w.id}`, w.id, 'm', w.perM),
      name: w.names[lang],
    })),
    ...GROUPS.flatMap((group) =>
      Object.entries(book[group]).map(([key, price]) =>
        row(`${group}.${key}`, key, UNITS[key] ?? 'pcs', price),
      ),
    ),
    // Builders' work, by its own unit and named `l_w_<key>`; a rate, so no brand.
    ...WORK_KEYS.map((key) => ({
      ...row(`works.${key}`, `w_${key}`, WORK_UNITS[key], book.works[key]),
      brand: '',
    })),
    {
      code: 'marginPercent',
      name: label('margin'),
      unit: 'percent',
      price: book.marginPercent,
      brand: '',
    },
  ]
}

export type PriceChange = { name: string; before: string; after: string }
export type PriceImport = {
  book: PriceBook
  changes: PriceChange[]
  /** Rows that could not be used: 1-based row number and what was in it. */
  problems: { row: number; text: string }[]
}

/** 45 000 · 45 000,50 · 45'000.5 ₸ */
export function parsePrice(text: string): number | null {
  let t = text.replace(/[\s  '’]/g, '').replace(/[^\d.,-]/g, '')
  // Both marks: the last one is the decimal point. One mark with three digits after it and
  // nothing else groups thousands.
  const comma = t.lastIndexOf(',')
  const dot = t.lastIndexOf('.')
  if (comma >= 0 && dot >= 0)
    t = comma > dot ? t.replaceAll('.', '').replace(',', '.') : t.replaceAll(',', '')
  else if (comma >= 0)
    t = /^\d{1,3}(,\d{3})+$/.test(t) ? t.replaceAll(',', '') : t.replace(',', '.')
  if (t === '' || !/^\d+(\.\d+)?$/.test(t)) return null
  return Number(t)
}

const HEAD = {
  code: /^(code|код|代码)$/i,
  name: /^(name|item|позиция|название|наименование|атау|名称|项目)/i,
  price: /^(price|цена|баға|бағасы|价格|单价)/i,
  brand: /^(brand|марка|品牌)/i,
}

/** Puts the prices of a filled-in table into the book. Nothing is saved here. */
export function importPrices(book: PriceBook, cells: string[][], lang: Lang): PriceImport {
  const changes: PriceChange[] = []
  const problems: PriceImport['problems'] = []
  const next: PriceBook = structuredClone(book)
  const headAt = cells.findIndex(
    (row) =>
      row.some((c) => HEAD.code.test(c.trim())) && row.some((c) => HEAD.price.test(c.trim())),
  )
  if (headAt < 0) return { book, changes, problems: [{ row: 1, text: 'head' }] }
  const at = (pattern: RegExp) => cells[headAt]!.findIndex((c) => pattern.test(c.trim()))
  const columns = {
    code: at(HEAD.code),
    name: at(HEAD.name),
    price: at(HEAD.price),
    brand: at(HEAD.brand),
  }
  cells.slice(headAt + 1).forEach((row, i) => {
    const get = (index: number) => (index < 0 ? '' : (row[index] ?? '').trim())
    const code = get(columns.code)
    const name = get(columns.name)
    const brand = get(columns.brand).slice(0, 80)
    const problem = (text: string) => problems.push({ row: headAt + 2 + i, text })
    if (code === '') {
      if (row.some((c) => c.trim() !== '')) problem(name || row.join(' ').trim().slice(0, 60))
      return
    }
    const price = parsePrice(get(columns.price))
    if (price === null) {
      problem(`${code}: ${get(columns.price) || '—'}`)
      return
    }
    const set = (before: number, write: () => void, key?: string) => {
      if (before !== price) {
        write()
        changes.push({ name: name || code, before: String(before), after: String(price) })
      }
      if (key && columns.brand >= 0 && brand !== (next.brands[key] ?? '')) {
        changes.push({ name: name || code, before: next.brands[key] ?? '', after: brand })
        if (brand) next.brands[key] = brand
        else delete next.brands[key]
      }
    }
    const [group, key = ''] = code.split(/\.(.*)/s) as [string, string?]
    if (group === 'front' || group === 'worktop') {
      const list: { id: string; names: PriceBook['fronts'][number]['names'] }[] =
        group === 'front' ? next.fronts : next.worktops
      const known = list.find((m) => m.id === key)
      if (known) {
        if (group === 'front') {
          const front = known as PriceBook['fronts'][number]
          set(front.perM2, () => {
            front.perM2 = price
          })
        } else {
          const worktop = known as PriceBook['worktops'][number]
          set(worktop.perM, () => {
            worktop.perM = price
          })
        }
        if (name && name !== known.names[lang]) {
          changes.push({ name: code, before: known.names[lang], after: name.slice(0, 120) })
          known.names[lang] = name.slice(0, 120)
        }
        return
      }
      if (key !== 'new' || !name) {
        problem(code)
        return
      }
      if (list.length >= 40) {
        problem(code)
        return
      }
      const id = `m-${Math.random().toString(36).slice(2, 10)}`
      const names = { ru: name, kk: name, zh: name, en: name }
      if (group === 'front') next.fronts.push({ id, names, perM2: price })
      else next.worktops.push({ id, names, perM: price, maxDepth: 600 })
      changes.push({ name, before: '', after: String(price) })
    } else if (group === 'sheet') {
      const sheet = next.carcassSheets.find((s) => String(s.thickness) === key)
      if (sheet)
        set(sheet.price, () => {
          sheet.price = price
        })
      else if (Number(key) > 0 && next.carcassSheets.length < 10) {
        next.carcassSheets.push({ thickness: Number(key), price })
        changes.push({ name: name || code, before: '', after: String(price) })
      } else problem(code)
    } else if ((SINGLES as readonly string[]).includes(code)) {
      const single = code as (typeof SINGLES)[number]
      set(
        next[single],
        () => {
          next[single] = price
        },
        single,
      )
    } else if (code === 'marginPercent')
      set(next.marginPercent, () => {
        next.marginPercent = price
      })
    else if (group === 'works' && (WORK_KEYS as readonly string[]).includes(key)) {
      const work = key as (typeof WORK_KEYS)[number]
      set(next.works[work], () => {
        next.works[work] = price
      })
    } else if (
      (GROUPS as readonly string[]).includes(group) &&
      Object.hasOwn(next[group as (typeof GROUPS)[number]], key)
    ) {
      const target = next[group as (typeof GROUPS)[number]] as Record<string, number>
      set(
        target[key]!,
        () => {
          target[key] = price
        },
        key,
      )
    } else problem(code)
  })
  const parsed = PriceBookSchema.safeParse(next)
  if (!parsed.success)
    return {
      book,
      changes: [],
      problems: parsed.error.issues
        .slice(0, 5)
        .map((issue) => ({ row: 0, text: issue.path.join('.') })),
    }
  return { book: parsed.data, changes, problems }
}
