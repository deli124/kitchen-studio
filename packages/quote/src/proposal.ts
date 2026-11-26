import { z } from 'zod'
import { finishesInUse, finishName } from './finishes'
import type { PriceBook, ProjectOptions } from './price-book'
import type { Quote } from './quote'
import type { Tier } from './tiers'
import { TourPlanSchema, tourPlan } from './tour'
import type { ApplianceKind, Lang, SceneGraphLike } from './types'

const money = z.number().finite().min(-1e9).max(1e9)
const names = z.object({
  ru: z.string().max(120),
  kk: z.string().max(120),
  zh: z.string().max(120),
  en: z.string().max(120),
})
const word = z.string().regex(/^[A-Za-z0-9_]{1,40}$/)

/**
 * What was promised to the customer, frozen. Later price changes and edits to the kitchen do not
 * touch it. No purchase price and no margin is in it.
 */
export const ProposalSchema = z
  .object({
    projectName: z.string().max(200),
    customerName: z.string().max(120),
    /** How much of the price list the customer sees. */
    detail: z.enum(['total', 'groups', 'lines']),
    currency: z.string().max(3),
    company: z.object({
      name: z.string().max(120),
      phone: z.string().max(60),
      address: z.string().max(200),
    }),
    note: z.string().max(1000),
    validDays: z.number().int().min(1).max(365),
    isSample: z.boolean(),
    lines: z
      .array(
        z.object({
          group: z.enum(['boards', 'fronts', 'worktop', 'hardware', 'services', 'works']),
          key: word,
          qty: z.number().finite().min(0).max(1e6),
          unit: z.enum(['sheet', 'm2', 'm', 'pcs', 'set', 'percent']),
          price: money,
          names: names.nullable(),
        }),
      )
      .max(80),
    subtotal: money,
    discount: money,
    discountPercent: z.number().min(0).max(100),
    vat: money,
    vatPercent: z.number().min(0).max(100),
    total: money,
    finishes: z
      .array(
        z.object({
          target: z.enum(['frontLower', 'frontUpper', 'worktop', 'handle']),
          names,
          color: z
            .string()
            .regex(/^#[0-9a-f]{3,8}$/i)
            .nullable(),
          image: z
            .string()
            .regex(/^\/material\/cc0\/[a-z0-9_]+\/thumb\.webp$/)
            .nullable(),
        }),
      )
      .max(12),
    modules: z
      .array(
        z.object({
          label: z.string().max(8),
          role: word,
          width: z.number(),
          depth: z.number(),
          height: z.number(),
          appliances: z.array(word).max(8),
        }),
      )
      .max(200),
    appliances: z.array(z.object({ kind: word, count: z.number().int().min(1).max(50) })).max(20),
    /** The same design in other materials, when the shop chose to show them. Totals only. */
    tiers: z
      .array(
        z.object({
          id: z.enum(['economy', 'standard', 'premium']),
          total: money,
          front: names.nullable(),
          worktop: names.nullable(),
          metalDrawers: z.boolean(),
          /** This is the one the proposal itself is for. */
          chosen: z.boolean(),
        }),
      )
      .max(3)
      .default([]),
    /** Where the rooms and doors are, for walking between the panoramas. */
    plan: TourPlanSchema.default({ rooms: [], doors: [] }),
  })
  .strict()
export type Proposal = z.infer<typeof ProposalSchema>

const everyLang = (pick: (lang: Lang) => string) => ({
  ru: pick('ru'),
  kk: pick('kk'),
  zh: pick('zh'),
  en: pick('en'),
})

export function makeProposal(input: {
  quote: Quote
  book: PriceBook
  options: ProjectOptions
  graph: SceneGraphLike
  projectName: string
  detail: Proposal['detail']
  swatch: (ref: string) => { color: string | null; image: string | null }
  /** Left out, the customer is shown the one price. */
  tiers?: { tier: Tier; quote: Quote; chosen: boolean }[]
}): Proposal {
  const { quote, book, options, graph, detail } = input
  if (quote.hasErrors) throw new Error('A quote with errors cannot be sent')
  const shown = (target: 'frontLower' | 'frontUpper' | 'worktop' | 'handle') =>
    target === 'worktop'
      ? quote.takeoff.slabs.length > 0
      : target === 'frontUpper'
        ? quote.takeoff.modules.some((m) => m.role === 'wall')
        : target !== 'handle' || quote.takeoff.hardware.handle + quote.takeoff.hardware.knob > 0
  return ProposalSchema.parse({
    projectName: input.projectName.slice(0, 200),
    customerName: options.customer.name,
    detail,
    currency: book.currency,
    company: book.company,
    note: options.note,
    validDays: book.validDays,
    isSample: book.isSample,
    lines: quote.lines.map((line) => ({
      group: line.group,
      key: line.key,
      qty: line.qty,
      unit: line.unit,
      price: line.price,
      names: line.name
        ? everyLang(() => line.name!.slice(0, 120))
        : line.materialId
          ? ((line.key === 'worktop' ? book.worktops : book.fronts).find(
              (m) => m.id === line.materialId,
            )?.names ?? null)
          : null,
    })),
    subtotal: quote.subtotal,
    discount: quote.discount,
    discountPercent: options.discountPercent,
    vat: quote.vat,
    vatPercent: book.vatPercent,
    total: quote.total,
    finishes: (['frontLower', 'frontUpper', 'worktop', 'handle'] as const)
      .filter(shown)
      .flatMap((target) =>
        finishesInUse(graph, target)
          .slice(0, 3)
          .filter((ref) => finishName(ref, 'ru') !== null)
          .map((ref) => ({
            target,
            names: everyLang((lang) => finishName(ref, lang) ?? ''),
            ...input.swatch(ref),
          })),
      ),
    modules: quote.takeoff.modules.map(({ label, role, width, depth, height, appliances }) => ({
      label,
      role,
      width,
      depth,
      height,
      appliances,
    })),
    appliances: (Object.entries(quote.takeoff.appliances) as [ApplianceKind, number][])
      .filter(([kind, count]) => count > 0 && kind !== 'pullOutPantry')
      .map(([kind, count]) => ({ kind, count })),
    plan: tourPlan(graph),
    tiers: (input.tiers ?? [])
      .filter((entry) => !entry.quote.hasErrors)
      .map(({ tier, quote: own, chosen }) => ({
        id: tier.id,
        total: own.total,
        front: book.fronts.find((m) => m.id === tier.frontId)?.names ?? null,
        // A wardrobe has no worktop to name.
        worktop:
          own.takeoff.slabs.length > 0
            ? (book.worktops.find((m) => m.id === tier.worktopId)?.names ?? null)
            : null,
        metalDrawers: tier.drawerSystem === 'metal',
        chosen,
      })),
  })
}

/** The part a customer's browser gets: with `total` the single prices are not even sent. */
export function publicProposal(proposal: Proposal) {
  const { lines, modules, ...rest } = proposal
  const groups = new Map<string, number>()
  for (const line of lines) groups.set(line.group, (groups.get(line.group) ?? 0) + line.price)
  return {
    ...rest,
    lines: proposal.detail === 'lines' ? lines : [],
    groups:
      proposal.detail === 'total' ? [] : [...groups].map(([group, price]) => ({ group, price })),
    cabinets: modules.filter((m) => m.role !== 'appliance' && m.role !== 'filler').length,
  }
}
export type PublicProposal = ReturnType<typeof publicProposal>

/** Digits for a wa.me link. Kazakhstan and Russia write 8 where the world writes +7. */
export function whatsappNumber(phone: string): string | null {
  const digits = phone.replace(/\D/g, '')
  if (digits.length === 11 && digits.startsWith('8')) return `7${digits.slice(1)}`
  if (digits.length === 10 && /^[79]/.test(digits)) return `7${digits}`
  return digits.length >= 10 && digits.length <= 15 ? digits : null
}
