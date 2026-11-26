import type { NextRequest } from 'next/server'
import { MAX_PRINT_BYTES } from '@/lib/plan-print'
import { printReader, readPrint, withinDay } from '@/lib/plan-print-server'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

export function GET(request: NextRequest) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  return sceneApiJson(request, { available: printReader() !== null })
}

/** A plan's picture (JPEG) in, the rooms printed on it out. */
export async function POST(request: NextRequest) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const reader = printReader()
  // Not a fault of the server: there is simply no reader here, as GET says.
  if (!reader) return sceneApiJson(request, { error: 'not_configured' }, { status: 404 })
  if (Number(request.headers.get('content-length')) > MAX_PRINT_BYTES)
    return sceneApiJson(request, { error: 'too_large' }, { status: 413 })
  const bytes = new Uint8Array(await request.arrayBuffer())
  if (bytes.byteLength > MAX_PRINT_BYTES)
    return sceneApiJson(request, { error: 'too_large' }, { status: 413 })
  if (!withinDay(reader)) return sceneApiJson(request, { error: 'day_full' }, { status: 429 })
  try {
    const { labels, spent } = await readPrint(reader, bytes)
    console.info('[plan-print]', spent.model, `in ${spent.input}`, `out ${spent.output}`)
    return sceneApiJson(request, { labels })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('[plan-print]', message)
    return message === 'picture_not_sized'
      ? sceneApiJson(request, { error: 'invalid_request' }, { status: 400 })
      : sceneApiJson(request, { error: 'read_failed' }, { status: 502 })
  }
}
