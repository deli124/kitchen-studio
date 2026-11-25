import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { CATALOG_ITEMS } from './catalog-items'

const PUBLIC = join(import.meta.dir, '../../../../../../apps/editor/public')

test('the catalog is local, CC0 and complete', () => {
  expect(CATALOG_ITEMS.length).toBeGreaterThan(60)
  expect(new Set(CATALOG_ITEMS.map((item) => item.id)).size).toBe(CATALOG_ITEMS.length)
  for (const item of CATALOG_ITEMS) {
    expect(/^\/items\/(cc0|ks)\//.test(item.src), item.src).toBe(true)
    for (const url of [item.src, item.thumbnail]) expect(existsSync(join(PUBLIC, url)), url).toBe(true)
    for (const size of item.dimensions!) expect(size).toBeGreaterThan(0)
    // Kitchen things are the size of kitchen things: a wrong unit would show here.
    expect(Math.max(...item.dimensions!)).toBeLessThan(5)
  }
})
