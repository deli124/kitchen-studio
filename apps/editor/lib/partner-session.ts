import { accountsEnabled, kindOf, requestSession } from './accounts'
import { type Partner, partnerOfShop } from './market'

/** The crew or supplier a request comes from, or why not. Read from the session cookie itself. */
export async function partnerOfRequest(
  request: Request,
): Promise<{ partner: Partner } | { error: 'unauthorized' | 'forbidden'; status: 401 | 403 }> {
  if (!accountsEnabled()) return { error: 'forbidden', status: 403 }
  const session = requestSession(request)
  if (!session) return { error: 'unauthorized', status: 401 }
  if (kindOf(session.shop) === 'shop') return { error: 'forbidden', status: 403 }
  const partner = await partnerOfShop(session.shop.id)
  // Paused partners are signed out by their account being suspended; this is the second lock.
  if (!partner || partner.status !== 'approved' || partner.kind !== kindOf(session.shop))
    return { error: 'forbidden', status: 403 }
  return { partner }
}
