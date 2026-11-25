import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { MATERIAL_CATALOG } from './material-library'

const PUBLIC = join(import.meta.dir, '../../../apps/editor/public')

test('every picture in the material library is a CC0 file that ships with the app', () => {
  const urls = MATERIAL_CATALOG.flatMap((item) => [
    item.previewThumbnailUrl,
    ...Object.values(item.preset.maps),
  ]).filter((url): url is string => typeof url === 'string')
  expect(urls.length).toBeGreaterThan(90)
  for (const url of urls) {
    expect(url.startsWith('/material/cc0/'), url).toBe(true)
    expect(existsSync(join(PUBLIC, url)), url).toBe(true)
  }
})
