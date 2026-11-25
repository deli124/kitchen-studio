import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { accountsEnabled, rootDataDir } from './accounts'
import { getSceneOperations } from './scene-store-server'

const SCENE_ID = /^[A-Za-z0-9_-]{1,64}$/

function sharesDirectory(): string {
  return join(/*turbopackIgnore: true*/ rootDataDir(), 'shares')
}

export function shareFile(id: string): string {
  if (!SCENE_ID.test(id)) throw new Error('Invalid scene id')
  return join(sharesDirectory(), id)
}

/** Off with accounts: an outside visitor has no shop to look in. The AR link is the one to send. */
export async function isSceneShared(id: string): Promise<boolean> {
  if (accountsEnabled()) return false
  if (!SCENE_ID.test(id)) return false
  try {
    return (await stat(shareFile(id))).isFile()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

export async function setSceneShared(id: string, shared: boolean): Promise<void> {
  if (accountsEnabled()) return
  const file = shareFile(id)
  if (shared) {
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, '')
  } else {
    await rm(file, { force: true })
  }
}

export function deleteSceneShare(id: string): Promise<void> {
  return setSceneShared(id, false)
}

export async function sharedSceneIds(): Promise<string[]> {
  if (accountsEnabled()) return []
  try {
    const entries = await readdir(sharesDirectory(), { withFileTypes: true })
    return entries
      .filter((entry) => entry.isFile() && SCENE_ID.test(entry.name))
      .map((entry) => entry.name)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

export async function isArtifactShared(sha256: string): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(sha256)) return false
  const ids = await sharedSceneIds()
  if (ids.length === 0) return false
  const operations = await getSceneOperations()
  for (const id of ids) {
    const scene = await operations.loadStoredScene(id)
    if (scene && JSON.stringify(scene.graph).includes(sha256)) return true
  }
  return false
}
