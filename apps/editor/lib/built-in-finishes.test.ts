import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { getCatalogMaterialById } from '@pascal-app/core'
import { BUILT_IN } from './built-in-finishes'

const PUBLIC = join(import.meta.dir, '../public')

const tabs = Object.entries(BUILT_IN) as [
  keyof typeof BUILT_IN,
  Record<string, readonly string[]>,
][]

test('every built-in finish is a library material whose pictures ship with the app', () => {
  for (const [tab, groups] of tabs) {
    for (const id of Object.values(groups).flat()) {
      const item = getCatalogMaterialById(id)
      expect(item, `${tab}: ${id}`).toBeDefined()
      for (const url of [item?.previewThumbnailUrl, ...Object.values(item?.preset.maps ?? {})]) {
        if (typeof url === 'string') expect(existsSync(join(PUBLIC, url)), url).toBe(true)
      }
    }
  }
})

test('a finish is offered once per tab', () => {
  for (const [tab, groups] of tabs) {
    const ids = Object.values(groups).flat()
    expect(new Set(ids).size, tab).toBe(ids.length)
  }
})

test("Kitchen Studio's own finishes are offered only on surfaces they are made for", () => {
  for (const [tab, groups] of tabs) {
    for (const id of Object.values(groups).flat()) {
      if (!id.startsWith('ks-')) continue
      expect(getCatalogMaterialById(id)?.surfaces, `${tab}: ${id}`).toContain(tab)
    }
  }
})

test('floors and walls offer the textured library, not only plain colours', () => {
  const textured = (tab: 'floor' | 'wall') =>
    Object.values(BUILT_IN[tab])
      .flat()
      .filter((id) => getCatalogMaterialById(id)?.preset.maps.albedoMap).length
  expect(textured('floor')).toBeGreaterThan(40)
  expect(textured('wall')).toBeGreaterThan(30)
})
