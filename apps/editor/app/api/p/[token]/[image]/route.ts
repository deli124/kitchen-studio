import { imageKind, imageResponse } from '@/lib/image-kind'
import { readProposalImage } from '@/lib/proposal-store'

export const dynamic = 'force-dynamic'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string; image: string }> },
) {
  const { token, image } = await params
  const bytes = /^\d{1,2}$/.test(image) ? await readProposalImage(token, Number(image)) : null
  const kind = bytes && imageKind(bytes)
  return bytes && kind ? imageResponse(bytes, kind) : new Response('Not found', { status: 404 })
}
