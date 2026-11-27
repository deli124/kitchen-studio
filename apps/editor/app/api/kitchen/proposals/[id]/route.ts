import { ProposalSchema } from '@kitchen/quote/proposal'
import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { accountsEnabled, requestSession } from '@/lib/accounts'
import { audit } from '@/lib/audit'
import { countStep } from '@/lib/diagnostics'
import { PROJECT_ID, readOptions, writeOrder } from '@/lib/kitchen-store'
import {
  createProposal,
  listProposals,
  type ProposalSummary,
  revokeProposal,
} from '@/lib/proposal-store'
import { resolvePublicUrl } from '@/lib/public-url'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'
import { getSceneOperations } from '@/lib/scene-store-server'

export const dynamic = 'force-dynamic'
type RouteParams = { params: Promise<{ id: string }> }

const withLinks = (request: NextRequest, proposals: ProposalSummary[]) => ({
  proposals: proposals.map(({ token, ...rest }) => ({
    ...rest,
    url: `${resolvePublicUrl(request)}/p/${token}`,
  })),
})

async function project(request: NextRequest, params: RouteParams['params']) {
  const { id } = await params
  if (!PROJECT_ID.test(id))
    return { error: sceneApiJson(request, { error: 'invalid' }, { status: 400 }) }
  const scene = await (await getSceneOperations()).loadStoredScene(id)
  return scene
    ? { id, scene }
    : { error: sceneApiJson(request, { error: 'not_found' }, { status: 404 }) }
}

export async function GET(request: NextRequest, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { id, error } = await project(request, params)
  return error ?? sceneApiJson(request, withLinks(request, await listProposals(id)))
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { id, scene, error } = await project(request, params)
  if (error) return error
  const parsed = ProposalSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success)
    return sceneApiJson(
      request,
      { error: 'invalid_proposal', details: parsed.error.issues },
      { status: 400 },
    )
  const result = await createProposal(id, { ...parsed.data, projectName: scene.name.slice(0, 200) })
  if (result === 'wrong_sums') return sceneApiJson(request, { error: result }, { status: 400 })
  if (result === 'full') return sceneApiJson(request, { error: result }, { status: 409 })
  const { status } = (await readOptions(id)).order
  await writeOrder(id, {
    total: result.total,
    currency: result.currency,
    ...(status === 'new' || status === 'measured' ? { status: 'quoted' as const } : {}),
  })
  await audit('proposal_sent', `${scene.name} · v${result.version}`)
  await countStep(accountsEnabled() ? requestSession(request) : null, 'proposal')
  return sceneApiJson(request, withLinks(request, await listProposals(id)))
}

const Revoke = z.object({ revoke: z.number().int().min(1) }).strict()

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { id, scene, error } = await project(request, params)
  if (error) return error
  const parsed = Revoke.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return sceneApiJson(request, { error: 'invalid' }, { status: 400 })
  const proposals = await revokeProposal(id, parsed.data.revoke)
  await audit('proposal_revoked', `${scene.name} · v${parsed.data.revoke}`)
  return sceneApiJson(request, withLinks(request, proposals))
}
