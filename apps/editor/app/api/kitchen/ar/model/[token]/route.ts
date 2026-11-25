import { readArModel } from '@/lib/ar-store'

export const dynamic = 'force-dynamic'

/** Open to anyone holding the link; the token is the key. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const bytes = await readArModel((await params).token)
  if (!bytes) return new Response('Not found', { status: 404 })
  return new Response(bytes as BodyInit, {
    headers: {
      'Content-Type': 'model/gltf-binary',
      'Cache-Control': 'private, max-age=60',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
    },
  })
}
