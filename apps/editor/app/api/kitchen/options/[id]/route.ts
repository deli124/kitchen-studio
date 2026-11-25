import { ProjectOptionsSchema } from '@kitchen/quote/price-book'
import type { NextRequest } from 'next/server'
import { PROJECT_ID, readOptions, writeOptions, writeOrder } from '@/lib/kitchen-store'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'
import { getSceneOperations } from '@/lib/scene-store-server'

export const dynamic = 'force-dynamic'
type RouteParams = { params: Promise<{ id: string }> }

export async function GET(request: NextRequest, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { id } = await params
  if (!PROJECT_ID.test(id)) return sceneApiJson(request, { error: 'invalid' }, { status: 400 })
  return sceneApiJson(request, await readOptions(id))
}

export async function PUT(request: NextRequest, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { id } = await params
  if (!PROJECT_ID.test(id)) return sceneApiJson(request, { error: 'invalid' }, { status: 400 })
  const parsed = ProjectOptionsSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success)
    return sceneApiJson(
      request,
      { error: 'invalid_options', details: parsed.error.issues },
      { status: 400 },
    )
  const operations = await getSceneOperations()
  if (!(await operations.loadStoredScene(id)))
    return sceneApiJson(request, { error: 'not_found' }, { status: 404 })
  return sceneApiJson(request, await writeOptions(id, parsed.data))
}

// A default would come back for a field that was not sent, and empty the list of payments.
const order = ProjectOptionsSchema.shape.order.unwrap()
const OrderPatch = order.extend({ payments: order.shape.payments.unwrap() }).partial().strict()

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { id } = await params
  if (!PROJECT_ID.test(id)) return sceneApiJson(request, { error: 'invalid' }, { status: 400 })
  const parsed = OrderPatch.safeParse(await request.json().catch(() => null))
  if (!parsed.success)
    return sceneApiJson(
      request,
      { error: 'invalid_order', details: parsed.error.issues },
      { status: 400 },
    )
  const operations = await getSceneOperations()
  if (!(await operations.loadStoredScene(id)))
    return sceneApiJson(request, { error: 'not_found' }, { status: 404 })
  return sceneApiJson(request, await writeOrder(id, parsed.data))
}
