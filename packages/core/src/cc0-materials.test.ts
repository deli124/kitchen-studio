import { expect, test } from 'bun:test'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { CC0_MATERIALS } from './cc0-materials'
import { KITCHEN_MATERIALS } from './kitchen-materials'
import { MATERIAL_CATALOG } from './material-library'

const PUBLIC = join(import.meta.dir, '../../../apps/editor/public')
const TEXTURES = join(PUBLIC, 'material/cc0')

type Cc0 = { slug: string; repeat: number; normal: boolean; rough: boolean }
const table = CC0_MATERIALS as Record<string, Cc0>

test('every picture in the material library is a CC0 file that ships with the app', () => {
  const urls = MATERIAL_CATALOG.flatMap((item) => [
    item.previewThumbnailUrl,
    ...Object.values(item.preset.maps),
  ]).filter((url): url is string => typeof url === 'string')
  expect(urls.length).toBeGreaterThan(300)
  for (const url of urls) {
    expect(url.startsWith('/material/cc0/'), url).toBe(true)
    expect(existsSync(join(PUBLIC, url)), url).toBe(true)
  }
})

test('the library holds about a hundred CC0 materials, each under one id', () => {
  expect(Object.keys(table).length).toBeGreaterThanOrEqual(95)
  const ids = MATERIAL_CATALOG.map((item) => item.id)
  expect(new Set(ids).size).toBe(ids.length)
  const known = new Set(ids)
  for (const id of Object.keys(table)) expect(known.has(id), id).toBe(true)
})

test("each of Kitchen Studio's own textured materials has its files and a real-world size", () => {
  for (const item of KITCHEN_MATERIALS) {
    const cc0 = table[item.id]
    if (!cc0) continue
    const folder = join(TEXTURES, cc0.slug)
    for (const name of ['color.webp', 'thumb.webp', 'color.txt']) {
      expect(existsSync(join(folder, name)), `${item.id}: ${name}`).toBe(true)
    }
    expect(existsSync(join(folder, 'normal.webp')), `${item.id}: normal`).toBe(cc0.normal)
    expect(existsSync(join(folder, 'rough.webp')), `${item.id}: rough`).toBe(cc0.rough)
    // Repeats per metre: from a 5 m slab to a 0.2 m weave.
    expect(cc0.repeat, item.id).toBeGreaterThan(0.19)
    expect(cc0.repeat, item.id).toBeLessThanOrEqual(5)
    expect(item.surfaces?.length, item.id).toBeGreaterThan(0)
  }
  const ks = KITCHEN_MATERIALS.filter((item) => table[item.id]).length
  expect(ks).toBeGreaterThanOrEqual(55)
})

test('every downloaded texture folder is used by a material', () => {
  const used = new Set(Object.values(table).map((cc0) => cc0.slug))
  for (const folder of readdirSync(TEXTURES)) expect(used.has(folder), folder).toBe(true)
})
