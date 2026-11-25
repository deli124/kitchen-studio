import { TourSceneSchema } from '@kitchen/quote/tour'
import type { NextRequest } from 'next/server'
import { PROJECT_ID } from '@/lib/kitchen-store'
import { listRenders, MAX_RENDER_BYTES, readScene, saveRender } from '@/lib/render-store'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'
import { getSceneOperations } from '@/lib/scene-store-server'

export const dynamic = 'force-dynamic'
type RouteParams = { params: Promise<{ id: string }> }

export async function GET(request: NextRequest, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { id } = await params
  if (!PROJECT_ID.test(id)) return sceneApiJson(request, { error: 'invalid' }, { status: 400 })
  const renders = await listRenders(id)
  const scenes = await Promise.all(renders.map((name) => readScene(id, name)))
  return sceneApiJson(request, { renders, scenes })
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { id } = await params
  if (!PROJECT_ID.test(id)) return sceneApiJson(request, { error: 'invalid' }, { status: 400 })
  if (Number(request.headers.get('content-length')) > MAX_RENDER_BYTES)
    return sceneApiJson(request, { error: 'too_large' }, { status: 413 })
  const operations = await getSceneOperations()
  if (!(await operations.loadStoredScene(id)))
    return sceneApiJson(request, { error: 'not_found' }, { status: 404 })
  const bytes = new Uint8Array(await request.arrayBuffer())
  if (bytes.byteLength > MAX_RENDER_BYTES)
    return sceneApiJson(request, { error: 'too_large' }, { status: 413 })
  // A panorama says which room it shows and where it was taken: `?scene=` holds that as JSON.
  const said = new URL(request.url).searchParams.get('scene')
  let scene = null
  if (said) {
    try {
      scene = TourSceneSchema.parse(JSON.parse(said))
    } catch {
      return sceneApiJson(request, { error: 'invalid' }, { status: 400 })
    }
  }
  const result = await saveRender(id, bytes, scene)
  if (result === 'not_an_image') return sceneApiJson(request, { error: result }, { status: 400 })
  if (result === 'full') return sceneApiJson(request, { error: result }, { status: 409 })
  return sceneApiJson(request, { renders: result })
}
