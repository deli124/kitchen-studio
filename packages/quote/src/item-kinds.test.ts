import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { itemKind, type KindSource, sameKind } from './item-kinds'

// The editor's own catalogue files, read as data (the test does not reach into the package's code).
const catalogue = (file: string): KindSource[] =>
  JSON.parse(
    readFileSync(
      join(import.meta.dir, '../../editor/src/components/ui/item-catalog', file),
      'utf8',
    ),
  )
const KS = catalogue('ks-items.json')
const ALL = [...KS, ...catalogue('cc0-items.json')]
const byId = (id: string) => ALL.find((item) => item.id === id)!
const ids = (items: KindSource[]) => items.map((item) => item.id)

describe('itemKind', () => {
  test('our own furniture', () => {
    const kinds = Object.fromEntries(KS.map((item) => [item.id, itemKind(item)]))
    expect(kinds['ks-bed-160']).toBe('bed')
    expect(kinds['ks-bed-90']).toBe('bed')
    expect(kinds['ks-nightstand']).toBe('bedside')
    expect(kinds['ks-sofa-corner']).toBe('sofa')
    expect(kinds['ks-armchair']).toBe('armchair')
    expect(kinds['ks-chair']).toBe('chair')
    expect(kinds['ks-office-chair']).toBe('chair')
    expect(kinds['ks-bench']).toBe('bench')
    expect(kinds['ks-coffee-table']).toBe('coffee-table')
    expect(kinds['ks-dining-table-140']).toBe('table')
    expect(kinds['ks-desk-120']).toBe('desk')
    expect(kinds['ks-table-lamp']).toBe('lamp')
    expect(kinds['ks-floor-lamp']).toBe('lamp')
    expect(kinds['ks-floor-plant']).toBe('plant')
    expect(kinds['ks-rug-300']).toBe('rug')
    expect(kinds['ks-curtains-200']).toBe('curtain')
    expect(kinds['ks-washer']).toBe('washer')
    expect(kinds['ks-shower-90']).toBe('shower')
  })

  test("a supplier's product is known by its name in any of our languages", () => {
    const product = (name: string) => itemKind({ id: 'market-p1', name, category: 'furniture' })
    expect(product('Диван «Милан» · ИП Ахметов')).toBe('sofa')
    expect(product('Кровать двуспальная')).toBe('bed')
    expect(product('Кресло')).toBe('armchair')
    expect(product('Орындық')).toBe('chair')
    expect(product('转角沙发')).toBe('sofa')
    expect(product('Шкаф-купе')).toBe('wardrobe')
    // Nothing to go on: the catalogue category.
    expect(product('Модель 42')).toBe('furniture')
  })
})

describe('sameKind', () => {
  test('a bed is offered beds only, itself first', () => {
    const offered = sameKind(byId('ks-bed-160'), ALL)
    expect(offered[0]!.id).toBe('ks-bed-160')
    expect(ids(offered).sort()).toEqual([
      'ks-bed-140',
      'ks-bed-160',
      'ks-bed-90',
      'ks-bed-m-140',
      'ks-bed-m-160',
      'ks-bed-m-180',
      'ks-bed-m-90',
    ])
  })

  test('sofas from both catalogues, but no armchairs or tables', () => {
    const offered = ids(sameKind(byId('ks-sofa-3'), ALL))
    expect(offered).toContain('ks-sofa-corner')
    expect(offered).toContain('cc0-sofa-01')
    expect(offered).not.toContain('ks-armchair')
    expect(offered).not.toContain('ks-coffee-table')
  })

  test('a lamp is not a table, and what hangs from the ceiling stays with its kind', () => {
    const tableLamp = ids(sameKind(byId('ks-table-lamp'), ALL))
    expect(tableLamp).toContain('ks-floor-lamp')
    expect(tableLamp).not.toContain('ks-dining-table-90')
    expect(tableLamp).not.toContain('cc0-modern-ceiling-lamp-01')
    const ceiling = ids(sameKind(byId('cc0-modern-ceiling-lamp-01'), ALL))
    expect(ceiling).toContain('cc0-lantern-chandelier-01')
    expect(ceiling).not.toContain('ks-floor-lamp')
  })

  test('the cabinet tile is a tool, never a replacement', () => {
    const tile = { id: 'cabinet', name: 'Cabinet', category: 'kitchen', tool: 'cabinet' }
    expect(ids(sameKind(byId('cc0-drawer-cabinet'), [...ALL, tile]))).not.toContain('cabinet')
  })
})
