import { type NextRequest, NextResponse } from 'next/server'
import { aiServer, MAX_IMAGE_BYTES, restyle } from '@/lib/ai-server'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'

export const dynamic = 'force-dynamic'
export const maxDuration = 200

export function GET(request: NextRequest) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  return sceneApiJson(request, { available: aiServer() !== null })
}

export async function POST(request: NextRequest) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const server = aiServer()
  if (!server) return sceneApiJson(request, { error: 'ai_not_configured' }, { status: 503 })
  if (Number(request.headers.get('content-length')) > MAX_IMAGE_BYTES + 10_000)
    return sceneApiJson(request, { error: 'too_large' }, { status: 413 })
  const form = await request.formData().catch(() => null)
  const image = form?.get('image')
  const prompt = String(form?.get('prompt') ?? '').trim()
  if (!(image instanceof Blob) || image.type !== 'image/png' || !prompt || prompt.length > 600)
    return sceneApiJson(request, { error: 'invalid_request' }, { status: 400 })
  if (image.size > MAX_IMAGE_BYTES)
    return sceneApiJson(request, { error: 'too_large' }, { status: 413 })
  try {
    const png = await restyle(server, new Uint8Array(await image.arrayBuffer()), prompt)
    return new NextResponse(png as BodyInit, {
      headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' },
    })
  } catch (error) {
    console.error('[ai]', error instanceof Error ? error.message : error)
    return sceneApiJson(request, { error: 'ai_failed' }, { status: 502 })
  }
}
