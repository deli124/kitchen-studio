import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  agreedJob,
  agreeInDeal,
  applyToJoin,
  approvedPartners,
  approvePartner,
  askCrew,
  catalog,
  crewsFor,
  dealForCrew,
  dealsOfCrew,
  dealsOfCustomer,
  declineDeal,
  deleteProduct,
  fileKind,
  listPartners,
  type Profile,
  partnerOfShop,
  priceOnTheTable,
  productsOf,
  rateCrew,
  readMarketFile,
  rejectApplication,
  reviewsOf,
  saveProduct,
  saveProductFile,
  sayInDeal,
  setPartnerPaused,
  updateProfile,
} from './market'

let dir: string
const before = process.env.PASCAL_DATA_DIR
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ks-market-'))
  process.env.PASCAL_DATA_DIR = dir
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  if (before === undefined) delete process.env.PASCAL_DATA_DIR
  else process.env.PASCAL_DATA_DIR = before
})

const profile = (name: string): Profile => ({
  name,
  city: 'Алматы',
  phone: '+7 701 000 00 00',
  about: '',
  services: ['kitchenFitting', 'tiling'],
})
const TOKEN = 'a'.repeat(22)
const OTHER = 'b'.repeat(22)
const about = {
  projectName: 'Кухня',
  shopName: 'Мебель',
  customerName: 'Айгерим',
  customerPhone: '',
}
const joined = async (kind: 'crew' | 'supplier', name: string, shopId: string) => {
  const applied = await applyToJoin(kind, profile(name))
  if (applied === 'full') throw new Error('full')
  return (await approvePartner(applied.id, shopId))!
}

describe('joining', () => {
  test('an application shows to nobody until it is approved, and can be turned away', async () => {
    const crew = await applyToJoin('crew', profile('Бригада'))
    const supplier = await applyToJoin('supplier', profile('Плитка'))
    if (crew === 'full' || supplier === 'full') throw new Error('full')
    expect(crew.status).toBe('pending')
    // A supplier has no services to offer.
    expect(supplier.services).toEqual([])
    expect(await approvedPartners('crew')).toEqual([])
    expect(await rejectApplication(supplier.id)).toBe(true)
    expect((await listPartners()).map((p) => p.id)).toEqual([crew.id])

    const approved = await approvePartner(crew.id, 'shop00000001')
    expect(approved?.status).toBe('approved')
    // Approved once: the same application cannot be tied to a second account.
    expect(await approvePartner(crew.id, 'shop00000002')).toBeNull()
    expect((await partnerOfShop('shop00000001'))?.id).toBe(crew.id)
    expect(await partnerOfShop('shop00000002')).toBeNull()
    // An approved partner is paused, never deleted, so its conversations stay.
    expect(await rejectApplication(crew.id)).toBe(false)
    expect(await setPartnerPaused(crew.id, true)).toBe(true)
    expect(await approvedPartners('crew')).toEqual([])
    expect(await setPartnerPaused(crew.id, false)).toBe(true)
    expect((await approvedPartners('crew')).length).toBe(1)
  })

  test("a partner edits its own profile and nobody else's", async () => {
    const crew = await joined('crew', 'Бригада', 'shop00000001')
    await joined('crew', 'Другая', 'shop00000002')
    const changed = await updateProfile('shop00000001', { ...profile('Новое имя'), city: 'Астана' })
    expect(changed?.id).toBe(crew.id)
    expect((await listPartners()).map((p) => p.name).sort()).toEqual(['Другая', 'Новое имя'])
    expect(await updateProfile('shop00000009', profile('Чужой'))).toBeNull()
  })
})

describe('agreeing on a price', () => {
  test("the job is the crew's to read once agreed, and only that crew's; where it is kept stays hidden", async () => {
    const crew = await joined('crew', 'Бригада', 'shop00000001')
    const other = await joined('crew', 'Другая', 'shop00000002')
    const job = { shop: 'shopaaaaaaaa', project: 'proj-1' }
    const deal = await askCrew(
      TOKEN,
      crew.id,
      about,
      { text: 'За 100?', price: 100_000 },
      Date.now(),
      job,
    )
    if (typeof deal === 'string') throw new Error(deal)
    expect(await agreedJob(crew.id, deal.id)).toBeNull()
    expect(dealForCrew(deal).drawings).toBe(false)
    const agreed = await agreeInDeal({ by: 'crew', crewId: crew.id }, deal.id)
    if (typeof agreed === 'string') throw new Error(agreed)
    expect((await agreedJob(crew.id, deal.id))?.job).toEqual(job)
    expect(await agreedJob(other.id, deal.id)).toBeNull()
    expect(await agreedJob(crew.id, '../../etc/x')).toBeNull()
    const told = dealForCrew(agreed)
    expect(told.drawings).toBe(true)
    expect('job' in told || 'customerKey' in told).toBe(false)
    // A deal made before there were jobs has none, and no drawings.
    const old = await askCrew(OTHER, crew.id, about, { text: 'x', price: 5 })
    if (typeof old === 'string') throw new Error(old)
    expect(old.job).toBeNull()
  })

  test('either side takes the price the other named, never its own', async () => {
    const crew = await joined('crew', 'Бригада', 'shop00000001')
    const deal = await askCrew(TOKEN, crew.id, about, { text: 'Сколько за монтаж?', price: null })
    if (typeof deal === 'string') throw new Error(deal)
    const customer = { by: 'customer', token: TOKEN } as const
    const side = { by: 'crew', crewId: crew.id } as const
    // Nothing to agree to yet.
    expect(await agreeInDeal(customer, deal.id)).toBe('no_price')
    const offer = await sayInDeal(side, deal.id, { text: 'Сделаем', price: 180_000 })
    if (typeof offer === 'string') throw new Error(offer)
    expect(priceOnTheTable(offer, 'customer')).toBe(180_000)
    // The crew cannot accept its own offer.
    expect(priceOnTheTable(offer, 'crew')).toBeNull()
    expect(await agreeInDeal(side, deal.id)).toBe('no_price')
    // The customer bargains; now it is the crew's turn to accept.
    await sayInDeal(customer, deal.id, { text: 'За 150?', price: 150_000 })
    expect(await agreeInDeal(customer, deal.id)).toBe('no_price')
    const agreed = await agreeInDeal(side, deal.id)
    if (typeof agreed === 'string') throw new Error(agreed)
    expect(agreed.status).toBe('agreed')
    expect(agreed.agreed?.price).toBe(150_000)
    // Agreed is the end of the bargaining.
    expect(await sayInDeal(customer, deal.id, { text: 'За 100?', price: 100_000 })).toBe('closed')
    expect(await declineDeal(side, deal.id)).toBe('closed')
  })

  test('nobody reads or writes in a conversation that is not theirs', async () => {
    const crew = await joined('crew', 'Бригада', 'shop00000001')
    const rival = await joined('crew', 'Другая', 'shop00000002')
    const deal = await askCrew(TOKEN, crew.id, about, { text: 'Здравствуйте', price: 200_000 })
    if (typeof deal === 'string') throw new Error(deal)
    expect((await dealsOfCustomer(OTHER)).length).toBe(0)
    expect((await dealsOfCrew(rival.id)).length).toBe(0)
    const stranger = { by: 'customer', token: OTHER } as const
    const other = { by: 'crew', crewId: rival.id } as const
    for (const side of [stranger, other]) {
      expect(await sayInDeal(side, deal.id, { text: 'x', price: 1 })).toBe('missing')
      expect(await agreeInDeal(side, deal.id)).toBe('missing')
      expect(await declineDeal(side, deal.id)).toBe('missing')
    }
    expect(await rateCrew(OTHER, deal.id, 1, 'плохо')).toBe('missing')
    // The link is not kept anywhere in what is stored, only its hash.
    expect(JSON.stringify(await dealsOfCrew(crew.id))).not.toContain(TOKEN)
    // Writing to the same crew again continues the conversation instead of opening another.
    await askCrew(TOKEN, crew.id, about, { text: 'Ещё вопрос', price: null })
    expect((await dealsOfCustomer(TOKEN)).length).toBe(1)
    expect((await dealsOfCustomer(TOKEN))[0]!.messages.length).toBe(2)
    // A crew that is not shown cannot be written to.
    await setPartnerPaused(rival.id, true)
    expect(await askCrew(TOKEN, rival.id, about, { text: 'Привет', price: null })).toBe('missing')
  })

  test('a crew is rated once, by a customer it worked for', async () => {
    const crew = await joined('crew', 'Бригада', 'shop00000001')
    const deal = await askCrew(TOKEN, crew.id, about, { text: 'За 200?', price: 200_000 })
    if (typeof deal === 'string') throw new Error(deal)
    expect(await rateCrew(TOKEN, deal.id, 5, 'Отлично')).toBe('not_agreed')
    await agreeInDeal({ by: 'crew', crewId: crew.id }, deal.id)
    const rated = await rateCrew(TOKEN, deal.id, 4, 'Хорошо')
    expect(typeof rated).toBe('object')
    expect(await rateCrew(TOKEN, deal.id, 1, 'Передумал')).toBe('rated')
    const [shown] = await approvedPartners('crew')
    expect(shown!.rating).toEqual({ sum: 4, count: 1 })
    expect(await reviewsOf(crew.id)).toMatchObject([{ stars: 4, text: 'Хорошо' }])
  })
})

describe('what suppliers sell', () => {
  const tile = {
    name: 'Керамогранит серый',
    category: 'tile',
    shape: 'surface',
    unit: 'm2',
    price: 7_500,
    width: 600,
    height: 600,
    depth: 0,
    note: '',
  } as const
  const webp = new Uint8Array([...Buffer.from('RIFF0000WEBPVP8 '), ...new Uint8Array(40)])
  const glb = new Uint8Array([...Buffer.from('glTF'), 2, 0, 0, 0, ...new Uint8Array(40)])

  test('files are told by their bytes', () => {
    expect(fileKind(webp)).toBe('webp')
    expect(fileKind(glb)).toBe('glb')
    expect(fileKind(new Uint8Array([0xff, 0xd8, 0xff, ...new Uint8Array(20)]))).toBe('jpg')
    expect(
      fileKind(new Uint8Array(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">'))),
    ).toBeNull()
    expect(
      fileKind(new Uint8Array(Buffer.from('<!doctype html><script>alert(1)</script>'))),
    ).toBeNull()
  })

  test('a supplier keeps its own products, with photos, and shops see them once it is approved', async () => {
    const supplier = await joined('supplier', 'Плитка', 'shop00000001')
    const rival = await joined('supplier', 'Другая', 'shop00000002')
    const product = await saveProduct(supplier.id, tile, null)
    if (typeof product === 'string') throw new Error(product)
    // Not somebody else's to change, to give a picture to, or to delete.
    expect(await saveProduct(rival.id, { ...tile, price: 1 }, product.id)).toBe('missing')
    expect(await saveProductFile(rival.id, product.id, 'photo', webp)).toBe('missing')
    expect(await deleteProduct(rival.id, product.id)).toBe(false)
    // A model is not a photo, and a web page is neither.
    expect(await saveProductFile(supplier.id, product.id, 'photo', glb)).toBe('bad_file')
    expect(
      await saveProductFile(
        supplier.id,
        product.id,
        'photo',
        new Uint8Array(Buffer.from('<html>'.repeat(9))),
      ),
    ).toBe('bad_file')
    const withPhoto = await saveProductFile(supplier.id, product.id, 'photo', webp)
    if (typeof withPhoto === 'string') throw new Error(withPhoto)
    const first = withPhoto.photo!
    expect((await readMarketFile(supplier.id, first))?.kind).toBe('webp')
    // A new photo replaces the old file.
    const again = await saveProductFile(supplier.id, product.id, 'photo', webp)
    if (typeof again === 'string') throw new Error(again)
    expect(await readMarketFile(supplier.id, first)).toBeNull()
    // Names that try to leave the folder are not looked at.
    expect(await readMarketFile(supplier.id, '../../accounts.json')).toBeNull()
    expect(await readMarketFile('../shops', again.photo!)).toBeNull()

    const shown = await catalog()
    expect(shown.map((p) => p.name)).toEqual(['Керамогранит серый'])
    expect(shown[0]!.supplier.name).toBe('Плитка')
    expect(shown[0]!.photoUrl).toBe(`/api/market/files/${supplier.id}/${again.photo}`)
    // Paused: its products and its files are gone from view, but not from its own shelf.
    await setPartnerPaused(supplier.id, true)
    expect(await catalog()).toEqual([])
    expect(await readMarketFile(supplier.id, again.photo!)).toBeNull()
    expect((await productsOf(supplier.id)).length).toBe(1)
    await setPartnerPaused(supplier.id, false)
    expect(await deleteProduct(supplier.id, product.id)).toBe(true)
    expect(await readMarketFile(supplier.id, again.photo!)).toBeNull()
  })
})

describe("the crews a shop's customer is shown", () => {
  const crews = [
    { id: 'a', city: 'Алматы' },
    { id: 'b', city: ' г. Астана ' },
    { id: 'c', city: 'астана' },
  ]

  test("only the shop's own town, however the town was typed", () => {
    expect(crewsFor(crews, 'Астана').map((c) => c.id)).toEqual(['b', 'c'])
    expect(crewsFor(crews, 'АЛМАТЫ').map((c) => c.id)).toEqual(['a'])
  })

  test('all of them when the shop has not said its town, or none has joined there', () => {
    expect(crewsFor(crews, '').map((c) => c.id)).toEqual(['a', 'b', 'c'])
    expect(crewsFor(crews, 'Шымкент').map((c) => c.id)).toEqual(['a', 'b', 'c'])
  })

  test('a crew the customer is already talking to stays, from another town too', () => {
    expect(crewsFor(crews, 'Астана', ['a']).map((c) => c.id)).toEqual(['a', 'b', 'c'])
  })
})
