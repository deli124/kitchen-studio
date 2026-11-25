import { randomBytes } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { type TourScene, TourSceneSchema } from '@kitchen/quote/tour'
import { imageKind } from './image-kind'
import { inOrder, kitchenDataDir, PROJECT_ID } from './kitchen-store'

/** Pictures of a project that the shop kept. They stay inside the shop until they go into a proposal. */
export const MAX_RENDER_BYTES = 6 * 1024 * 1024
export const MAX_RENDERS = 16
export const RENDER_NAME = /^[A-Za-z0-9_-]{12}\.(jpg|webp)$/

async function folder(id: string) {
  if (!PROJECT_ID.test(id)) throw new Error('Invalid project id')
  return join(/*turbopackIgnore: true*/ await kitchenDataDir(), 'renders', id)
}

/** Oldest first. */
export async function listRenders(id: string): Promise<string[]> {
  const dir = await folder(id)
  const names = (await readdir(dir).catch(() => [])).filter((name) => RENDER_NAME.test(name))
  const dated = await Promise.all(
    names.map(async (name) => ({
      name,
      at: (await stat(join(/*turbopackIgnore: true*/ dir, name))).mtimeMs,
    })),
  )
  return dated.sort((a, b) => a.at - b.at).map((file) => file.name)
}

const sceneFile = (dir: string, name: string) => join(/*turbopackIgnore: true*/ dir, `${name}.json`)

/** For a panorama: the room it shows, where it was taken and which way it looks. Null for a still. */
export async function readScene(id: string, name: string): Promise<TourScene | null> {
  if (!RENDER_NAME.test(name)) return null
  const stored = await readFile(sceneFile(await folder(id), name), 'utf8').catch(() => null)
  if (!stored) return null
  try {
    return TourSceneSchema.safeParse(JSON.parse(stored)).data ?? null
  } catch {
    return null
  }
}

export async function saveRender(
  id: string,
  bytes: Uint8Array,
  scene: TourScene | null = null,
): Promise<'full' | 'not_an_image' | string[]> {
  const dir = await folder(id)
  const kind = imageKind(bytes)
  if (!kind) return 'not_an_image'
  return inOrder(dir, async () => {
    if ((await listRenders(id)).length >= MAX_RENDERS) return 'full'
    await mkdir(dir, { recursive: true })
    const file = join(
      /*turbopackIgnore: true*/ dir,
      `${randomBytes(9).toString('base64url')}.${kind}`,
    )
    await writeFile(`${file}.tmp`, bytes)
    await rename(`${file}.tmp`, file)
    if (scene) await writeFile(`${file}.json`, JSON.stringify(scene))
    return listRenders(id)
  })
}

export async function readRender(id: string, name: string): Promise<Uint8Array | null> {
  if (!RENDER_NAME.test(name)) return null
  return readFile(join(/*turbopackIgnore: true*/ await folder(id), name)).catch(() => null)
}

export async function deleteRender(id: string, name: string): Promise<string[]> {
  if (RENDER_NAME.test(name)) {
    const dir = await folder(id)
    await rm(join(/*turbopackIgnore: true*/ dir, name), { force: true })
    await rm(sceneFile(dir, name), { force: true })
  }
  return listRenders(id)
}

export async function deleteRenders(id: string) {
  await rm(await folder(id), { recursive: true, force: true })
}
