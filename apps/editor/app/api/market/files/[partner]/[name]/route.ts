import { NextResponse } from 'next/server'
import { readMarketFile } from '@/lib/market'

export const dynamic = 'force-dynamic'

const TYPES = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', glb: 'model/gltf-binary' }

/** A supplier's picture or model. Public, like a shop window; gone when the supplier is paused. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ partner: string; name: string }> },
) {
  const { partner, name } = await params
  const found = await readMarketFile(partner, name)
  if (!found) return new NextResponse(null, { status: 404 })
  return new NextResponse(found.bytes as BodyInit, {
    headers: {
      'Content-Type': TYPES[found.kind],
      // A new upload gets a new name, so an old address never shows a new file.
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    },
  })
}
