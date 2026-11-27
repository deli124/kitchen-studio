import { NextResponse } from 'next/server'
import { allowStepReport, sameOrigin, smallJson } from '@/lib/account-http'
import { accountsEnabled, kindOf, requestSession } from '@/lib/accounts'
import { recordStep, StepReportSchema, sessionDir } from '@/lib/diagnostics'

export const dynamic = 'force-dynamic'

/** A step only the browser sees: a plan drawn from a CAD file, a link sent to the customer. */
export async function POST(request: Request) {
  if (!sameOrigin(request))
    return NextResponse.json({ error: 'origin_not_allowed' }, { status: 403 })
  const session = accountsEnabled() ? requestSession(request) : null
  if (accountsEnabled() && !session)
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  if (session && kindOf(session.shop) !== 'shop')
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  const parsed = StepReportSchema.safeParse(await smallJson(request, 1024))
  if (!parsed.success) return NextResponse.json({ error: 'invalid_request' }, { status: 400 })
  if (!allowStepReport(request, session?.shop.id ?? 'root'))
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
  await recordStep(sessionDir(session)!, parsed.data.step)
  return new NextResponse(null, { status: 204 })
}
