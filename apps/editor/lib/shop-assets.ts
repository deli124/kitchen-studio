import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { inOrder, kitchenDataDir, readJson, writeJson } from './kitchen-store'
import {
  type CatalogProduct,
  fileKind,
  MAX_MODEL_BYTES,
  MAX_PHOTO_BYTES,
  ProductInput,
} from './market'

// A shop's own tiles, boards, wallpapers and models: kept in the shop's folder and shown to nobody
// else. They have the shape of a supplier's product, so the editor lays and places them the same way.

const ID = /^[A-Za-z0-9_-]{12}$/
const FILE_NAME = /^[A-Za-z0-9_-]{12}\.(webp|jpg|png|glb)$/
const newId = () => randomBytes(9).toString('base64url')
export const MAX_ASSETS_PER_SHOP = 300

const AssetSchema = ProductInput.extend({
  id: z.string().regex(ID),
  photo: z.string().regex(FILE_NAME).nullable(),
  model: z.string().regex(FILE_NAME).nullable(),
  createdAt: z.string().max(40),
})
export type ShopAsset = z.infer<typeof AssetSchema>
export { ProductInput as AssetInput }

const listFile = async () => join(/*turbopackIgnore: true*/ await kitchenDataDir(), 'assets.json')
const filesDir = async () => join(/*turbopackIgnore: true*/ await kitchenDataDir(), 'assets')

async function readAssets(): Promise<ShopAsset[]> {
  return z.array(AssetSchema).parse((await readJson(await listFile())) ?? [])
}
const change = async <T>(work: (assets: ShopAsset[]) => T | Promise<T>) => {
  const file = await listFile()
  return inOrder(file, async () => {
    const assets = z.array(AssetSchema).parse((await readJson(file)) ?? [])
    const result = await work(assets)
    await writeJson(file, assets)
    return result
  })
}

export const assetFileUrl = (name: string) => `/api/kitchen/assets/files/${name}`

/** The shop's own things in the shape the editor already knows from suppliers. */
export async function ownCatalog(): Promise<CatalogProduct[]> {
  return (await readAssets()).map((asset) => ({
    ...asset,
    partnerId: asset.id,
    modelBy: null,
    own: true,
    supplier: {
      id: asset.id,
      kind: 'supplier',
      name: '',
      city: '',
      phone: '',
      about: '',
      services: [],
      stars: null,
      ratings: 0,
    },
    photoUrl: asset.photo ? assetFileUrl(asset.photo) : null,
    modelUrl: asset.model ? assetFileUrl(asset.model) : null,
  }))
}

export async function saveAsset(
  input: z.infer<typeof ProductInput>,
  id: string | null,
  now = Date.now(),
): Promise<ShopAsset | 'missing' | 'full'> {
  return change((assets) => {
    if (id) {
      const asset = assets.find((a) => a.id === id)
      if (!asset) return 'missing'
      Object.assign(asset, input)
      return asset
    }
    if (assets.length >= MAX_ASSETS_PER_SHOP) return 'full'
    const asset: ShopAsset = {
      ...input,
      id: newId(),
      photo: null,
      model: null,
      createdAt: new Date(now).toISOString(),
    }
    assets.push(asset)
    return asset
  })
}

export async function deleteAsset(id: string): Promise<boolean> {
  const gone = await change((assets) => {
    const index = assets.findIndex((a) => a.id === id)
    return index >= 0 ? assets.splice(index, 1)[0]! : null
  })
  const dir = await filesDir()
  for (const name of [gone?.photo, gone?.model])
    if (name) await rm(join(/*turbopackIgnore: true*/ dir, name), { force: true })
  return !!gone
}

/** A picture or a model for one of the shop's own things. The file it replaces is removed. */
export async function saveAssetFile(
  id: string,
  what: 'photo' | 'model',
  bytes: Uint8Array,
): Promise<ShopAsset | 'missing' | 'bad_file' | 'too_large'> {
  const kind = fileKind(bytes)
  const picture = kind === 'webp' || kind === 'jpg' || kind === 'png'
  if (what === 'photo' ? !picture : kind !== 'glb') return 'bad_file'
  if (bytes.length > (what === 'photo' ? MAX_PHOTO_BYTES : MAX_MODEL_BYTES)) return 'too_large'
  const name = `${newId()}.${kind}`
  const dir = await filesDir()
  const saved = await change(async (assets) => {
    const found = assets.find((a) => a.id === id)
    if (!found) return 'missing' as const
    await mkdir(dir, { recursive: true })
    await writeFile(join(/*turbopackIgnore: true*/ dir, name), bytes)
    const old = found[what]
    found[what] = name
    return { found, old }
  })
  if (saved === 'missing') return 'missing'
  if (saved.old) await rm(join(/*turbopackIgnore: true*/ dir, saved.old), { force: true })
  return saved.found
}

export async function readAssetFile(
  name: string,
): Promise<{ bytes: Uint8Array; kind: 'webp' | 'jpg' | 'png' | 'glb' } | null> {
  if (!FILE_NAME.test(name)) return null
  const bytes = await readFile(join(/*turbopackIgnore: true*/ await filesDir(), name)).catch(
    () => null,
  )
  return bytes ? { bytes, kind: name.split('.').pop() as 'webp' | 'jpg' | 'png' | 'glb' } : null
}
