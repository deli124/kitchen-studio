import { NextResponse } from 'next/server'
import { catalog } from '@/lib/market'

export const dynamic = 'force-dynamic'

/** What suppliers sell, for a shop to design with. The proxy lets in whoever may use the shop. */
export async function GET() {
  return NextResponse.json(
    { products: await catalog() },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
