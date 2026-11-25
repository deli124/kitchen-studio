import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { accountsEnabled, readAccounts, rootDataDir } from './accounts'
import { kitchenDataDir, PROJECT_ID } from './kitchen-store'
import { currentSession } from './shop-context'

/**
 * A model shared for phones. The link is a 128-bit random token, so it cannot be guessed, and it
 * carries only the furniture: no prices, no customer, no way back to the project.
 */
export const AR_TOKEN = /^[A-Za-z0-9_-]{22}$/
export const MAX_MODEL_BYTES = 40 * 1024 * 1024

// Models are in one place for the whole server, because a phone with a link has no shop. Which
// project a model belongs to is written in the shop's own folder.
const dir = () => join(/*turbopackIgnore: true*/ rootDataDir(), 'ar')
const modelFile = (token: string) => join(/*turbopackIgnore: true*/ dir(), `${token}.glb`)
const ownerFile = (token: string) => join(/*turbopackIgnore: true*/ dir(), `${token}.shop`)
const projectFile = async (id: string) =>
  join(/*turbopackIgnore: true*/ await kitchenDataDir(), 'ar', `${id}.project`)

export async function arTokenFor(id: string): Promise<string | null> {
  if (!PROJECT_ID.test(id)) return null
  try {
    const token = (await readFile(await projectFile(id), 'utf8')).trim()
    return AR_TOKEN.test(token) ? token : null
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/** A binary glTF: the magic word, version 2, and a length that matches. */
export function isGlb(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 20) return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return (
    view.getUint32(0, true) === 0x46546c67 &&
    view.getUint32(4, true) === 2 &&
    view.getUint32(8, true) === bytes.byteLength
  )
}

/** Keeps the link when the kitchen changes, so a code already sent shows the new version. */
export async function saveArModel(id: string, bytes: Uint8Array): Promise<string> {
  if (!PROJECT_ID.test(id)) throw new Error('Invalid project id')
  const token = (await arTokenFor(id)) ?? randomBytes(16).toString('base64url')
  await mkdir(dir(), { recursive: true })
  const temporary = `${modelFile(token)}.tmp`
  await writeFile(temporary, bytes)
  await rename(temporary, modelFile(token))
  await writeFile(ownerFile(token), (await currentSession())?.shop.id ?? '')
  const pointer = await projectFile(id)
  await mkdir(dirname(pointer), { recursive: true })
  await writeFile(pointer, token)
  return token
}

/** The shop a link belongs to: null without accounts, undefined when the shop is gone or suspended. */
export async function arShop(token: string): Promise<string | null | undefined> {
  if (!AR_TOKEN.test(token)) return undefined
  if (!accountsEnabled()) return null
  const id = (await readFile(ownerFile(token), 'utf8').catch(() => '')).trim()
  return readAccounts().shops.find((shop) => shop.id === id && !shop.suspended)?.id
}

export async function readArModel(token: string): Promise<Uint8Array | null> {
  if ((await arShop(token)) === undefined) return null
  try {
    return await readFile(modelFile(token))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export async function deleteArModel(id: string): Promise<void> {
  const token = await arTokenFor(id)
  if (token)
    for (const file of [modelFile(token), ownerFile(token)]) await rm(file, { force: true })
  if (PROJECT_ID.test(id)) await rm(await projectFile(id), { force: true })
}
