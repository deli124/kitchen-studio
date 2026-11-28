import { NextResponse } from 'next/server'
import { allowTrialRequest, sameOrigin } from '@/lib/account-http'
import { requestTrial, TrialFormSchema } from '@/lib/trials'

export const dynamic = 'force-dynamic'

const answer = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/**
 * A shop or a designer asks for a free trial from the public page. Nobody is signed in; the
 * platform's administrator reads the request and sends an invitation link.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return answer({ error: 'forbidden' }, 403)
  if (Number(request.headers.get('content-length')) > 4_000)
    return answer({ error: 'too_large' }, 413)
  const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null
  // A field people never see: a form filled in by a robot fills it in, and is thanked and dropped.
  if (raw && typeof raw === 'object' && raw.website) return answer({ ok: true })
  if (!allowTrialRequest(request)) return answer({ error: 'rate_limited' }, 429)
  if (raw && typeof raw === 'object') delete raw.website
  const form = TrialFormSchema.safeParse(raw)
  if (!form.success) return answer({ error: 'invalid' }, 400)
  const made = await requestTrial(form.data)
  return made === 'full' ? answer({ error: 'full' }, 503) : answer({ ok: true })
}
