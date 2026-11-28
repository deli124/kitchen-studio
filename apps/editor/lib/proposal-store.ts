import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ProjectOptionsSchema } from '@kitchen/quote/price-book'
import { type Proposal, ProposalSchema, publicProposal } from '@kitchen/quote/proposal'
import { type TourScene, TourSceneSchema } from '@kitchen/quote/tour'
import { z } from 'zod'
import { accountsEnabled, readAccounts, rootDataDir, shopDataDir } from './accounts'
import { arTokenFor, readArModel } from './ar-store'
import { auditFor } from './audit'
import { imageKind } from './image-kind'
import {
  inOrder,
  kitchenDataDir,
  PROJECT_ID,
  readJson,
  shopContact,
  visiblePriceBook,
  writeJson,
  writeOrder,
} from './kitchen-store'
import { listRenders, readRender, readScene } from './render-store'
import { readSceneThumbnail } from './scene-thumbnails'
import { currentSession } from './shop-context'

export const PROPOSAL_TOKEN = /^[A-Za-z0-9_-]{22}$/
export const MAX_PROPOSALS = 60
const IMAGE = /^\d{1,3}-\d{1,2}\.(jpg|webp)$/

const StoredSchema = z.object({
  version: z.number().int().min(1),
  token: z.string().regex(PROPOSAL_TOKEN),
  createdAt: z.string(),
  createdBy: z.string(),
  validUntil: z.string(),
  proposal: ProposalSchema,
  images: z.array(z.string().regex(IMAGE)),
  /** For each picture that is a panorama, the room and the spot; null for a still. */
  scenes: z.array(TourSceneSchema.nullable()).default([]),
  /** The 3D model as it was: if the shop replaces it, this proposal no longer shows one. */
  ar: z.object({ token: z.string(), hash: z.string() }).nullable(),
  views: z.number().int(),
  viewedAt: z.string().nullable(),
  accepted: z.object({ at: z.string(), name: z.string(), phone: z.string() }).nullable(),
  revoked: z.boolean(),
})
type Stored = z.infer<typeof StoredSchema>
export type ProposalSummary = Pick<
  Stored,
  | 'version'
  | 'token'
  | 'createdAt'
  | 'createdBy'
  | 'validUntil'
  | 'views'
  | 'viewedAt'
  | 'accepted'
  | 'revoked'
> & {
  total: number
  currency: string
}

const LinkSchema = z.object({
  shop: z.string(),
  project: z.string().regex(PROJECT_ID),
  version: z.number().int().min(1),
})

// A customer with a link has no shop, so the link alone has to lead to the right shop's folder.
const linkFile = (token: string) =>
  join(/*turbopackIgnore: true*/ rootDataDir(), 'proposals', `${token}.json`)
const proposalsDir = (kitchenDir: string, id: string) =>
  join(/*turbopackIgnore: true*/ kitchenDir, 'proposals', id)
const documentFile = (dir: string, version: number) =>
  join(/*turbopackIgnore: true*/ dir, `${version}.json`)
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex').slice(0, 32)

async function readStored(dir: string, version: number): Promise<Stored | null> {
  const stored = await readJson(documentFile(dir, version))
  return stored === null ? null : StoredSchema.parse(stored)
}

async function readAll(dir: string): Promise<Stored[]> {
  const versions = (await readdir(dir).catch(() => []))
    .flatMap((name) => /^(\d+)\.json$/.exec(name)?.[1] ?? [])
    .map(Number)
    .sort((a, b) => b - a)
  return (await Promise.all(versions.map((version) => readStored(dir, version)))).filter(
    (p) => p !== null,
  )
}

const summary = ({ proposal, images: _images, ar: _ar, ...rest }: Stored): ProposalSummary => ({
  ...rest,
  total: proposal.total,
  currency: proposal.currency,
})

async function ownDir(id: string) {
  if (!PROJECT_ID.test(id)) throw new Error('Invalid project id')
  return proposalsDir(await kitchenDataDir(), id)
}

/** Newest first. */
export async function listProposals(id: string): Promise<ProposalSummary[]> {
  return (await readAll(await ownDir(id))).map(summary)
}

/** Numbers that do not add up must not reach a customer. */
export function addsUp(p: Proposal, roundTo: number): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 1
  // Totals are only ever rounded up, to the shop's own step.
  const rounding = p.total - (p.subtotal - p.discount) * (1 + p.vatPercent / 100)
  return (
    near(
      p.lines.reduce((sum, line) => sum + line.price, 0),
      p.subtotal,
    ) &&
    near(p.discount, (p.subtotal * p.discountPercent) / 100) &&
    near(p.vat, (p.total * p.vatPercent) / (100 + p.vatPercent)) &&
    rounding > -0.01 &&
    rounding < roundTo + 0.01
  )
}

export async function createProposal(
  id: string,
  sent: Proposal,
): Promise<'full' | 'wrong_sums' | ProposalSummary> {
  const book = await visiblePriceBook()
  // What the shop is called and how long a price holds is the shop's to say, not the browser's.
  const proposal = ProposalSchema.parse({
    ...sent,
    company: book.company,
    currency: book.currency,
    validDays: book.validDays,
    vatPercent: book.vatPercent,
    isSample: book.isSample,
  })
  if (!addsUp(proposal, book.roundTo)) return 'wrong_sums'
  const dir = await ownDir(id)
  const session = await currentSession()
  return inOrder(dir, async () => {
    const before = await readAll(dir)
    if (before.length >= MAX_PROPOSALS) return 'full'
    const version = (before[0]?.version ?? 0) + 1
    await mkdir(dir, { recursive: true })
    const pictures: Uint8Array[] = []
    const taken: (TourScene | null)[] = []
    for (const name of await listRenders(id)) {
      const bytes = await readRender(id, name)
      if (!bytes) continue
      pictures.push(bytes)
      taken.push(await readScene(id, name))
    }
    const thumbnail = pictures.length === 0 ? await readSceneThumbnail(id) : null
    if (thumbnail) pictures.push(thumbnail)
    const images: string[] = []
    const scenes: (TourScene | null)[] = []
    for (const [index, bytes] of pictures.entries()) {
      const kind = imageKind(bytes)
      if (!kind) continue
      scenes.push(taken[index] ?? null)
      images.push(`${version}-${index}.${kind}`)
      await writeFile(join(/*turbopackIgnore: true*/ dir, images.at(-1)!), bytes)
    }
    const arToken = await arTokenFor(id)
    const model = arToken ? await readArModel(arToken) : null
    const now = new Date()
    const stored: Stored = {
      version,
      token: randomBytes(16).toString('base64url'),
      createdAt: now.toISOString(),
      createdBy: session?.user.name ?? '',
      validUntil: new Date(now.getTime() + proposal.validDays * 86_400_000).toISOString(),
      proposal,
      images,
      scenes,
      ar: arToken && model ? { token: arToken, hash: hash(model) } : null,
      views: 0,
      viewedAt: null,
      accepted: null,
      revoked: false,
    }
    await writeJson(documentFile(dir, version), stored)
    await writeJson(linkFile(stored.token), { shop: session?.shop.id ?? '', project: id, version })
    return summary(stored)
  })
}

export type PromisedProposal = {
  version: number
  createdAt: string
  proposal: Proposal
  acceptedBy: { name: string; phone: string } | null
}

/** What a contract is written from: the version the customer accepted, else the latest one sent. */
export async function promisedProposal(id: string): Promise<PromisedProposal | null> {
  const open = (await readAll(await ownDir(id))).filter((p) => !p.revoked)
  const chosen = open.find((p) => p.accepted) ?? open[0]
  return chosen
    ? {
        version: chosen.version,
        createdAt: chosen.createdAt,
        proposal: chosen.proposal,
        acceptedBy: chosen.accepted && {
          name: chosen.accepted.name,
          phone: chosen.accepted.phone,
        },
      }
    : null
}

export async function revokeProposal(id: string, version: number): Promise<ProposalSummary[]> {
  const dir = await ownDir(id)
  await inOrder(dir, async () => {
    const stored = await readStored(dir, version)
    if (stored) await writeJson(documentFile(dir, version), { ...stored, revoked: true })
  })
  return listProposals(id)
}

export async function deleteProposals(id: string) {
  const dir = await ownDir(id)
  for (const { token } of await listProposals(id).catch(() => []))
    await rm(linkFile(token), { force: true })
  await rm(dir, { recursive: true, force: true })
}

type Found = {
  shop: string | null
  dir: string
  kitchenDir: string
  stored: Stored
  project: string
}

/** Null when the link is unknown, withdrawn, or its shop is gone or suspended. */
async function find(token: string): Promise<Found | null> {
  if (!PROPOSAL_TOKEN.test(token)) return null
  const link = LinkSchema.safeParse(await readJson(linkFile(token)))
  if (!link.success) return null
  const { shop, project, version } = link.data
  if (accountsEnabled() && !readAccounts().shops.some((s) => s.id === shop && !s.suspended))
    return null
  const base = accountsEnabled() ? shopDataDir(shop) : rootDataDir()
  const kitchenDir = join(/*turbopackIgnore: true*/ base, 'kitchen')
  const dir = proposalsDir(kitchenDir, project)
  const stored = await readStored(dir, version)
  if (!stored || stored.token !== token || stored.revoked) return null
  return { shop: accountsEnabled() ? shop : null, dir, kitchenDir, stored, project }
}

/** Which shop's project a customer's link is about, for a crew the customer agrees with. */
export async function proposalJob(
  token: string,
): Promise<{ shop: string | null; project: string } | null> {
  const found = await find(token)
  return found ? { shop: found.shop, project: found.project } : null
}

/** Whose customer page a link is, for counting what breaks there; the link itself is not kept. */
export async function proposalShop(token: string): Promise<string | null> {
  if (!accountsEnabled() || !PROPOSAL_TOKEN.test(token)) return null
  const link = LinkSchema.safeParse(await readJson(linkFile(token)))
  if (!link.success) return null
  return readAccounts().shops.some((s) => s.id === link.data.shop) ? link.data.shop : null
}

const expired = (stored: Stored) =>
  !stored.accepted && new Date(stored.validUntil).getTime() < Date.now()

export async function proposalForCustomer(token: string) {
  const found = await find(token)
  if (!found) return null
  const { stored, dir, shop } = found
  const newer = (await readAll(dir)).some(
    (other) => other.version > stored.version && !other.revoked,
  )
  const model = stored.ar ? await readArModel(stored.ar.token) : null
  return {
    ...publicProposal(stored.proposal),
    // A shop's new phone number is better than the old one; everything else stays as promised.
    phone: (await shopContact(shop)).phone || stored.proposal.company.phone,
    version: stored.version,
    createdAt: stored.createdAt,
    validUntil: stored.validUntil,
    images: stored.images.map((_, index) => `/api/p/${token}/${index}`),
    scenes: stored.images.map((_, index) => stored.scenes[index] ?? null),
    ar: stored.ar && model && hash(model) === stored.ar.hash ? `/ar/${stored.ar.token}` : null,
    accepted: stored.accepted ? { at: stored.accepted.at, name: stored.accepted.name } : null,
    state: (stored.accepted
      ? 'accepted'
      : newer
        ? 'replaced'
        : expired(stored)
          ? 'expired'
          : 'open') as 'accepted' | 'replaced' | 'expired' | 'open',
  }
}
export type CustomerProposal = NonNullable<Awaited<ReturnType<typeof proposalForCustomer>>>

export async function readProposalImage(token: string, index: number): Promise<Uint8Array | null> {
  const found = await find(token)
  const name = found?.stored.images[index]
  return found && name
    ? readFile(join(/*turbopackIgnore: true*/ found.dir, name)).catch(() => null)
    : null
}

export async function recordView(token: string) {
  const found = await find(token)
  if (!found) return
  await inOrder(found.dir, async () => {
    const stored = await readStored(found.dir, found.stored.version)
    if (stored)
      await writeJson(documentFile(found.dir, stored.version), {
        ...stored,
        views: stored.views + 1,
        viewedAt: new Date().toISOString(),
      })
  })
}

export const AcceptSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(60),
    agreed: z.literal(true),
  })
  .strict()

/** The first yes counts. Saying it again changes nothing. */
export async function acceptProposal(
  token: string,
  sent: z.infer<typeof AcceptSchema>,
): Promise<'gone' | 'closed' | 'accepted'> {
  const found = await find(token)
  if (!found) return 'gone'
  const { dir, shop, project, kitchenDir } = found
  const outcome = await inOrder(dir, async () => {
    const all = await readAll(dir)
    const stored = all.find((p) => p.version === found.stored.version)
    if (!stored || stored.revoked) return 'gone' as const
    if (stored.accepted) return 'again' as const
    if (expired(stored) || all.some((p) => p.version > stored.version && !p.revoked))
      return 'closed' as const
    await writeJson(documentFile(dir, stored.version), {
      ...stored,
      accepted: { at: new Date().toISOString(), name: sent.name, phone: sent.phone },
    })
    return stored
  })
  if (outcome === 'gone' || outcome === 'closed') return outcome
  if (outcome === 'again') return 'accepted'
  const options = join(/*turbopackIgnore: true*/ kitchenDir, 'projects', `${project}.json`)
  const order = ProjectOptionsSchema.safeParse(await readJson(options)).data?.order
  // A shop that has already gone further keeps its own status.
  const early = !order || ['new', 'measured', 'quoted', 'lost'].includes(order.status)
  await writeOrder(
    project,
    {
      total: outcome.proposal.total,
      currency: outcome.proposal.currency,
      ...(early ? { status: 'accepted' as const } : {}),
    },
    kitchenDir,
  )
  if (shop)
    await auditFor(
      shop,
      sent.name,
      'proposal_accepted',
      `${outcome.proposal.projectName} · v${outcome.version}`,
    )
  return 'accepted'
}
