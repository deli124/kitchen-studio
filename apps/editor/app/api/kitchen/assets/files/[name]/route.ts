import { NextResponse } from 'next/server'
import { readAssetFile } from '@/lib/shop-assets'

export const dynamic = 'force-dynamic'

const TYPES = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', glb: 'model/gltf-binary' }

/** A picture or model the shop uploaded for itself. Only that shop's people get this far. */
export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  const found = await readAssetFile((await params).name)
  if (!found) return new NextResponse(null, { status: 404 })
  return new NextResponse(found.bytes as BodyInit, {
    headers: {
      'Content-Type': TYPES[found.kind],
      // A new upload gets a new name; kept in this browser only, since another shop must not see it.
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    },
  })
}
