import type { NextRequest } from 'next/server'
import { HiddenFinishesSchema, readHiddenFinishes, writeHiddenFinishes } from '@/lib/kitchen-store'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'
import { isOwner } from '@/lib/shop-context'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  return sceneApiJson(request, { hidden: await readHiddenFinishes() })
}

export async function PUT(request: NextRequest) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  if (!(await isOwner())) return sceneApiJson(request, { error: 'forbidden' }, { status: 403 })
  const parsed = HiddenFinishesSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return sceneApiJson(request, { error: 'invalid' }, { status: 400 })
  await writeHiddenFinishes(parsed.data.hidden)
  return sceneApiJson(request, parsed.data)
}
