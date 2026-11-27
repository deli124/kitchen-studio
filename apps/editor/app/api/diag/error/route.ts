import { NextResponse } from 'next/server'
import { allowErrorReport, sameOrigin, smallJson } from '@/lib/account-http'
import { accountsEnabled, requestSession, rootDataDir, shopDataDir } from '@/lib/accounts'
import {
  browserOf,
  cleanPath,
  ErrorReportSchema,
  recordError,
  shortMessage,
  shortStack,
} from '@/lib/diagnostics'
import { proposalShop } from '@/lib/proposal-store'

export const dynamic = 'force-dynamic'
const MAX_BYTES = 16 * 1024

/**
 * What broke in a browser. Open to pages nobody is signed in to (a customer's proposal, the login
 * page): those land with the shop the link belongs to, or in the root's list, never with the key.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request))
    return NextResponse.json({ error: 'origin_not_allowed' }, { status: 403 })
  const parsed = ErrorReportSchema.safeParse(await smallJson(request, MAX_BYTES))
  if (!parsed.success) return NextResponse.json({ error: 'invalid_request' }, { status: 400 })
  const { page, token } = cleanPath(parsed.data.path)
  const shop = accountsEnabled()
    ? (requestSession(request)?.shop.id ?? (token ? await proposalShop(token) : null))
    : null
  if (!allowErrorReport(request, shop ?? 'root'))
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
  await recordError(shop ? shopDataDir(shop) : rootDataDir(), {
    at: new Date().toISOString(),
    kind: parsed.data.kind,
    page,
    browser: browserOf(request.headers.get('user-agent') ?? ''),
    message: shortMessage(parsed.data.message),
    stack: shortStack(parsed.data.stack ?? ''),
  })
  return new NextResponse(null, { status: 204 })
}
