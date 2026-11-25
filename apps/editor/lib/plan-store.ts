import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { imageKind } from './image-kind'
import { inOrder, kitchenDataDir } from './kitchen-store'

/** Floor plan pictures a shop traces rooms from, named by their content so one picture is kept once. */
export const MAX_PLAN_BYTES = 4 * 1024 * 1024
const MAX_PLANS = 2000
export const PLAN_NAME = /^[0-9a-f]{32}\.(jpg|webp)$/

const folder = async () => join(/*turbopackIgnore: true*/ await kitchenDataDir(), 'plans')

export async function savePlan(
  bytes: Uint8Array,
): Promise<{ name: string } | { error: 'not_an_image' | 'full' }> {
  const kind = imageKind(bytes)
  if (!kind) return { error: 'not_an_image' }
  const dir = await folder()
  const name = `${createHash('sha256').update(bytes).digest('hex').slice(0, 32)}.${kind}`
  return inOrder(dir, async () => {
    await mkdir(dir, { recursive: true })
    const names = (await readdir(dir)).filter((entry) => PLAN_NAME.test(entry))
    if (names.includes(name)) return { name }
    if (names.length >= MAX_PLANS) return { error: 'full' as const }
    const file = join(/*turbopackIgnore: true*/ dir, name)
    const temporary = `${file}.${randomUUID()}.tmp`
    await writeFile(temporary, bytes)
    await rename(temporary, file)
    return { name }
  })
}

export async function readPlan(name: string): Promise<Uint8Array | null> {
  if (!PLAN_NAME.test(name)) return null
  return readFile(join(/*turbopackIgnore: true*/ await folder(), name)).catch(() => null)
}
