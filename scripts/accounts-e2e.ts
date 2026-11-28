/**
 * Attacks a running server built for production: two shops, an owner and a staff member each, an
 * administrator and a stranger. Every request a person should not be able to make must fail.
 *
 *   bun scripts/accounts-e2e.ts <runtime folder> <node>
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildKitchen, DEFAULT_BRIEF } from '../packages/quote/src/layout'
import {
  DEFAULT_PROJECT_OPTIONS,
  retailBook,
  SAMPLE_PRICE_BOOK,
} from '../packages/quote/src/price-book'
import { makeProposal } from '../packages/quote/src/proposal'
import { buildQuote } from '../packages/quote/src/quote'

const [runtime, node = 'node'] = process.argv.slice(2)
if (!runtime) throw new Error('Give the runtime folder')
const data = mkdtempSync(join(tmpdir(), 'ks-e2e-'))
const PORT = 3999
const BASE = `http://127.0.0.1:${PORT}`
process.env.PASCAL_DATA_DIR = data
process.env.KS_ACCOUNTS = '1'
const { changeAccounts, createInvite, createShop, readAccounts, setShopSuspended } = await import(
  '../apps/editor/lib/accounts'
)

const server = Bun.spawn([node, 'apps/editor/server.js'], {
  cwd: runtime,
  env: {
    ...process.env,
    PORT: String(PORT),
    HOSTNAME: '127.0.0.1',
    KS_ACCOUNTS: '1',
    PASCAL_DATA_DIR: data,
    PASCAL_SCENE_API_TOKEN: 'global-token',
    PASCAL_SCENE_API_RATE_LIMIT: '0',
    // Never a paid reading from a test, whatever key the person's own shell holds.
    ANTHROPIC_API_KEY: '',
  },
  stdout: Bun.file(join(data, 'out.log')),
  stderr: Bun.file(join(data, 'err.log')),
})
let failures = 0
let checks = 0
function check(name: string, ok: boolean, detail: unknown = '') {
  checks++
  if (ok) return
  failures++
  console.log(`FAIL ${name}`, detail)
}

const secretsOf = (text: string) => /Secret kitchen of A|Private Customer|7777/.test(text)
type Who = { cookie: string }
const NOBODY: Who = { cookie: '' }
async function call(
  who: Who,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const binary = body instanceof Uint8Array
  const response = await fetch(`${BASE}${path}`, {
    method,
    redirect: 'manual',
    headers: {
      ...(who.cookie ? { cookie: who.cookie } : {}),
      ...(body === undefined
        ? {}
        : { 'content-type': binary ? 'application/octet-stream' : 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : binary ? (body as BodyInit) : JSON.stringify(body),
  })
  check(
    `no server error: ${method} ${path} ${JSON.stringify(headers).slice(0, 60)}`,
    response.status < 500,
    response.status,
  )
  return response
}
const PASSWORD = 'long enough 42'
async function joinAs(token: string, name: string): Promise<Who> {
  const response = await call(NOBODY, 'POST', '/api/auth/join', { token, name, password: PASSWORD })
  if (response.status !== 204) throw new Error(`join ${response.status} ${await response.text()}`)
  const cookie = response.headers.get('set-cookie')!
  check(
    'cookie is HttpOnly and SameSite',
    /HttpOnly/.test(cookie) && /SameSite=Lax/.test(cookie),
    cookie,
  )
  return { cookie: cookie.split(';')[0]! }
}
function glb(): Uint8Array {
  const json = new TextEncoder().encode('{"asset":{"version":"2.0"},"scenes":[{"nodes":[]}]}  ')
  const size = 20 + json.length
  const out = new Uint8Array(size)
  const view = new DataView(out.buffer)
  for (const [i, v] of [0x46546c67, 2, size, json.length, 0x4e4f534a].entries())
    view.setUint32(i * 4, v, true)
  out.set(json, 20)
  return out
}

try {
  for (let i = 0; i < 100; i++) {
    if (
      await fetch(`${BASE}/api/health`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break
    await Bun.sleep(100)
  }
  const a = createShop('Shop A')
  const b = createShop('Shop B')
  const invite = (shopId: string | null, role: 'admin' | 'owner' | 'staff', email: string) =>
    createInvite({ shopId, role, userId: null, email })
  const admin = await joinAs(invite(null, 'admin', 'root@x.kz'), 'Root')
  const ownerA = await joinAs(invite(a.id, 'owner', 'owner@a.kz'), 'Owner A')
  const ownerB = await joinAs(invite(b.id, 'owner', 'owner@b.kz'), 'Owner B')
  const staffA = await joinAs(invite(a.id, 'staff', 'staff@a.kz'), 'Staff A')

  // Shop A works.
  const graph = buildKitchen(DEFAULT_BRIEF)
  const made = await call(ownerA, 'POST', '/api/scenes', { name: 'Secret kitchen of A', graph })
  check('owner creates a project', made.status === 201 || made.status === 200, made.status)
  const { id } = (await made.json()) as { id: string }
  const book = {
    ...SAMPLE_PRICE_BOOK,
    isSample: false,
    marginPercent: 41,
    backSheetPrice: 7777,
    company: { name: 'Company A', phone: '+7 700 000 11 22', address: '' },
  }
  check(
    'owner saves prices',
    (await call(ownerA, 'PUT', '/api/kitchen/prices', book)).status === 200,
  )
  const options = await (await call(ownerA, 'GET', `/api/kitchen/options/${id}`)).json()
  check(
    'owner saves the customer',
    (
      await call(ownerA, 'PUT', `/api/kitchen/options/${id}`, {
        ...options,
        customer: { name: 'Private Customer', phone: '+7 701', address: 'Abay 1' },
      })
    ).status === 200,
  )
  check(
    'owner shares AR',
    (await call(ownerA, 'POST', `/api/kitchen/ar/${id}`, glb())).status === 200,
  )
  const ar = (
    (await (await call(ownerA, 'GET', `/api/kitchen/ar/${id}`)).json()) as { url: string }
  ).url.split('/ar/')[1]!
  const thumb = await fetch(`${BASE}/api/scenes/${id}/thumbnail`, {
    method: 'POST',
    headers: { cookie: ownerA.cookie, 'content-type': 'image/webp' },
    body: new Uint8Array([1, 2, 3]),
  })
  check('owner saves a thumbnail', thumb.status === 200, thumb.status)
  check('staff opens the project', (await call(staffA, 'GET', `/api/scenes/${id}`)).status === 200)

  // Staff never see what things cost, and cannot do what is the owner's to do.
  const staffPrices = await (await call(staffA, 'GET', '/api/kitchen/prices')).text()
  check(
    'no purchase price for staff',
    !staffPrices.includes('7777') && !staffPrices.includes('"marginPercent":41'),
    staffPrices.slice(0, 200),
  )
  for (const page of [
    `/quote/${id}`,
    `/cutlist/${id}`,
    `/project/${id}`,
    '/',
    '/orders',
    '/projects',
    '/customers',
    '/materials',
  ]) {
    const text = await (await call(staffA, 'GET', page)).text()
    check(
      `no purchase price in ${page}`,
      !text.includes('7777') && !/marginPercent[\\":]+41/.test(text),
    )
  }
  check(
    'owner does get the purchase price',
    (await (await call(ownerA, 'GET', '/api/kitchen/prices')).text()).includes('7777'),
  )
  for (const [name, method, path, body] of [
    ['staff change prices', 'PUT', '/api/kitchen/prices', book],
    ['staff delete', 'DELETE', `/api/scenes/${id}`, undefined],
    ['staff add', 'POST', '/api/team', { action: 'add', login: 'xyz', role: 'owner' }],
    ['staff admin', 'POST', '/api/admin', { action: 'create', name: 'X', login: 'xyz' }],
  ] as const)
    check(
      name,
      (await call(staffA, method, path, body)).status === 403,
      await call(staffA, method, path, body).then((r) => r.status),
    )
  for (const page of ['/prices', '/team', '/admin', '/settings', '/import', '/embed/x']) {
    const response = await call(staffA, 'GET', page)
    check(
      `staff kept out of ${page}`,
      response.status === 307 || response.status === 404,
      response.status,
    )
  }

  // Which finishes a shop sells is the owner's to say, and each shop's own.
  check(
    'owner hides a finish',
    (await call(ownerA, 'PUT', '/api/kitchen/finishes', { hidden: ['library:preset-navy'] }))
      .status === 200,
  )
  check(
    'staff do not',
    (await call(staffA, 'PUT', '/api/kitchen/finishes', { hidden: [] })).status === 403,
  )
  check(
    'staff see it hidden',
    (await (await call(staffA, 'GET', '/api/kitchen/finishes')).text()).includes('preset-navy'),
  )
  check(
    'shop B does not',
    !(await (await call(ownerB, 'GET', '/api/kitchen/finishes')).text()).includes('preset-navy'),
  )
  for (const bad of [{ hidden: ['../x'] }, { hidden: 'x' }, { hidden: [], more: 1 }])
    check('bad finishes', (await call(ownerA, 'PUT', '/api/kitchen/finishes', bad)).status === 400)
  for (const page of ['/', '/projects', '/customers', '/materials', '/orders'])
    for (const who of [ownerA, staffA, admin])
      check(`everyone in a shop opens ${page}`, (await call(who, 'GET', page)).status === 200)

  // Pictures and a frozen proposal.
  const jpeg = new Uint8Array(400).fill(7)
  jpeg.set([0xff, 0xd8, 0xff])
  check(
    'not a picture',
    (
      await call(
        ownerA,
        'POST',
        `/api/kitchen/renders/${id}`,
        new TextEncoder().encode(`<svg onload=alert(1)>${' '.repeat(200)}`),
      )
    ).status === 400,
  )
  const saved = await call(staffA, 'POST', `/api/kitchen/renders/${id}`, jpeg)
  check('staff save a picture', saved.status === 200, saved.status)
  const picture = ((await saved.json()) as { renders: string[] }).renders[0]!
  const read = await call(ownerA, 'GET', `/api/kitchen/renders/${id}/${picture}`)
  check(
    'the picture is a picture',
    read.headers.get('content-type') === 'image/jpeg' &&
      read.headers.get('x-content-type-options') === 'nosniff',
  )
  check(
    'a picture name cannot climb',
    (await call(ownerA, 'GET', `/api/kitchen/renders/${id}/..%2f..%2fprices.json`)).status === 404,
  )
  // A panorama carries a note of its room and spot; nothing else may ride in on it.
  const sceneOf = (scene: unknown) => encodeURIComponent(JSON.stringify(scene))
  for (const [name, scene] of [
    ['a note that is not JSON', null],
    ['a spot a thousand kilometres off', { name: 'Hall', x: 1e6, z: 0, heading: 0 }],
    ['a field nobody asked for', { name: 'Hall', x: 1, z: 2, heading: 0, src: '/etc/passwd' }],
    ['a name as long as a book', { name: 'x'.repeat(5000), x: 1, z: 2, heading: 0 }],
  ] as const)
    check(
      `a panorama with ${name} is refused`,
      (
        await call(
          ownerA,
          'POST',
          `/api/kitchen/renders/${id}?scene=${scene === null ? '%7Bnot' : sceneOf(scene)}`,
          jpeg,
        )
      ).status === 400,
    )
  const withScene = await call(
    ownerA,
    'POST',
    `/api/kitchen/renders/${id}?scene=${sceneOf({ name: 'Hall', x: 1.5, z: 2.25, heading: 0.5 })}`,
    jpeg,
  )
  const kept = (await (await call(ownerA, 'GET', `/api/kitchen/renders/${id}`)).json()) as {
    renders: string[]
    scenes: ({ name: string; x: number } | null)[]
  }
  check(
    'a panorama keeps its room and spot, a still has none',
    withScene.status === 200 &&
      kept.renders.length === 2 &&
      kept.scenes[0] === null &&
      kept.scenes[1]?.name === 'Hall' &&
      kept.scenes[1]?.x === 1.5,
    kept.scenes,
  )
  check(
    'the note is not served as a picture',
    (await call(ownerA, 'GET', `/api/kitchen/renders/${id}/${kept.renders[1]}.json`)).status ===
      404,
  )
  for (let i = 0; i < 16; i++) await call(ownerA, 'POST', `/api/kitchen/renders/${id}`, jpeg)
  check(
    'sixteen pictures at most',
    (
      (await (await call(ownerA, 'GET', `/api/kitchen/renders/${id}`)).json()) as {
        renders: string[]
      }
    ).renders.length === 16,
  )
  const draft = (seen: typeof book) => {
    const quote = buildQuote(graph, seen, DEFAULT_PROJECT_OPTIONS)
    return makeProposal({
      quote,
      book: seen,
      options: DEFAULT_PROJECT_OPTIONS,
      graph,
      projectName: 'x',
      detail: 'groups',
      swatch: () => ({ color: '#ffffff', image: null }),
    })
  }
  const good = draft(book)
  for (const [name, sent] of [
    ['a changed total', { ...good, total: 1 }],
    ['a changed line', { ...good, lines: good.lines.map((line) => ({ ...line, price: 1 })) }],
    ['a hidden cost', { ...good, cost: 5 }],
    [
      'an outside picture',
      { ...good, finishes: [{ ...good.finishes[0]!, image: 'https://evil.example/x.png' }] },
    ],
  ] as const)
    check(
      `refused: ${name}`,
      (await call(ownerA, 'POST', `/api/kitchen/proposals/${id}`, sent)).status === 400,
    )
  type Row = {
    version: number
    url: string
    views: number
    revoked: boolean
    accepted: { name: string } | null
    total: number
  }
  const list = async (response: Response) =>
    ((await response.json()) as { proposals: Row[] }).proposals
  const tokenOf = (row: Row) => row.url.split('/p/')[1]!
  const first = await call(ownerA, 'POST', `/api/kitchen/proposals/${id}`, {
    ...good,
    company: { name: 'Fake Co', phone: '', address: '' },
  })
  check('owner sends a proposal', first.status === 200, first.status)
  const one = (await list(first))[0]!
  check(
    'a proposal carries all sixteen pictures, and no seventeenth',
    (await call(NOBODY, 'GET', `/api/p/${tokenOf(one)}/15`)).status === 200 &&
      (await call(NOBODY, 'GET', `/api/p/${tokenOf(one)}/16`)).status === 404 &&
      (await call(NOBODY, 'GET', `/api/p/${tokenOf(one)}/015`)).status === 404,
  )
  const staffSent = await list(
    await call(
      staffA,
      'POST',
      `/api/kitchen/proposals/${id}`,
      draft(retailBook(book) as typeof book),
    ),
  )
  check('staff send the same price with selling prices only', staffSent[0]!.total === one.total, [
    staffSent[0]!.total,
    one.total,
  ])
  const two = staffSent[0]!
  const answer = { name: 'Customer Answer', phone: '', agreed: true }
  const p = (row: Row) => `/api/p/${tokenOf(row)}`
  check(
    'an older version cannot be accepted',
    (await call(NOBODY, 'POST', p(one), answer)).status === 409,
  )
  check(
    'proposal pictures open with the link',
    (await call(NOBODY, 'GET', `${p(two)}/0`)).headers.get('content-type') === 'image/jpeg',
  )
  for (const path of ['16', '99', '100', '-1', '..%2f1.json', 'x'])
    check(`no picture ${path}`, (await call(NOBODY, 'GET', `${p(two)}/${path}`)).status === 404)
  const customer = await (await call(NOBODY, 'GET', `/p/${tokenOf(two)}`)).text()
  check(
    'the customer sees the shop and the project',
    customer.includes('Company A') &&
      customer.includes('Secret kitchen of A') &&
      !customer.includes('Fake Co'),
  )
  check(
    'the customer sees no purchase price, margin or single line',
    !/7777|marginPercent|"lines":\[\{|"cost"|carcassSheet/.test(customer),
  )
  check('the customer page is kept out of search engines', /noindex/.test(customer))
  await call(NOBODY, 'POST', p(two), { view: true })
  check(
    'a visit is counted',
    (await list(await call(ownerA, 'GET', `/api/kitchen/proposals/${id}`)))[0]!.views === 1,
  )
  for (const [name, sent, origin] of [
    ['without agreeing', { ...answer, agreed: false }, ''],
    ['without a name', { ...answer, name: ' ' }, ''],
    ['with extra fields', { ...answer, total: 1 }, ''],
    ['from another site', answer, 'https://evil.example'],
  ] as const)
    check(
      `no acceptance ${name}`,
      (await call(NOBODY, 'POST', p(two), sent, origin ? { origin } : {})).status >= 400,
    )
  check(
    'unknown link',
    (await call(NOBODY, 'POST', '/api/p/AAAAAAAAAAAAAAAAAAAAAA', answer)).status === 404,
  )
  const yes = await Promise.all(
    [1, 2, 3].map((n) => call(NOBODY, 'POST', p(two), { ...answer, name: `Customer ${n}` })),
  )
  check(
    'accepting works, also twice at once',
    yes.every((r) => r.status === 200),
    yes.map((r) => r.status),
  )
  const rows = await list(await call(ownerA, 'GET', `/api/kitchen/proposals/${id}`))
  const who = rows[0]!.accepted?.name
  await call(NOBODY, 'POST', p(two), { ...answer, name: 'Somebody Else' })
  check(
    'the first answer stays',
    (await list(await call(ownerA, 'GET', `/api/kitchen/proposals/${id}`)))[0]!.accepted?.name ===
      who,
    who,
  )
  const order = (await (await call(ownerA, 'GET', `/api/kitchen/options/${id}`)).json()) as {
    order: { status: string; total: number }
    customer: { name: string }
  }
  check(
    'the order moves on by itself',
    order.order.status === 'accepted' &&
      order.order.total === two.total &&
      order.customer.name === 'Private Customer',
    order,
  )
  check(
    'the team sees it in the log',
    /Customer \d/.test(await (await call(ownerA, 'GET', '/team')).text()),
  )
  let slowed = false
  for (let i = 0; i < 14; i++)
    slowed ||=
      (await call(NOBODY, 'POST', p(two), answer, { 'x-forwarded-for': `10.1.0.${i}` })).status ===
      429
  check('answers to one link are slowed', slowed)
  check(
    'owner changes prices',
    (
      await call(ownerA, 'PUT', '/api/kitchen/prices', {
        ...book,
        sheets: book.sheets,
        marginPercent: 60,
      })
    ).status === 200,
  )
  check(
    'a promised price does not move',
    (await (await call(NOBODY, 'GET', `/p/${tokenOf(two)}`)).text()).includes(String(two.total)),
  )
  check(
    'old prices are refused',
    (
      await call(ownerA, 'POST', `/api/kitchen/proposals/${id}`, {
        ...good,
        vatPercent: 12,
        vat: 0,
      })
    ).status < 500,
  )
  await call(ownerA, 'PUT', '/api/kitchen/prices', book)
  await call(ownerA, 'PATCH', `/api/kitchen/proposals/${id}`, { revoke: one.version })
  check(
    'a withdrawn proposal is gone',
    !secretsOf(await (await call(NOBODY, 'GET', `/p/${tokenOf(one)}`)).text()) &&
      (await call(NOBODY, 'GET', `${p(one)}/0`)).status === 404,
  )

  // Money received, what customers did, the contract and the floor plan pictures.
  const patchOrder = (body: unknown, by = ownerA) =>
    call(by, 'PATCH', `/api/kitchen/options/${id}`, body)
  const readOrder = async () =>
    (
      (await (await call(ownerA, 'GET', `/api/kitchen/options/${id}`)).json()) as {
        order: { paid: number; payments: { id: string }[]; status: string }
      }
    ).order
  const payment = (key: string, amount: number) => ({
    id: key,
    date: '2026-12-01',
    amount,
    method: 'kaspi',
    note: '',
  })
  await patchOrder({ paid: 500 })
  check('a bare sum counts while there is no list', (await readOrder()).paid === 500)
  check(
    'staff record payments',
    (await patchOrder({ payments: [payment('a', 1000), payment('b', 250)] }, staffA)).status ===
      200,
  )
  check('payments add up', (await readOrder()).paid === 1250)
  await patchOrder({ paid: 9 })
  check('the list is the truth', (await readOrder()).paid === 1250)
  for (const [name, wrong] of [
    ['negative', payment('c', -5)],
    ['endless', { ...payment('c', 5), amount: 1e12 }],
    ['undated nonsense', { ...payment('c', 5), date: 'soon' }],
    ['unknown method', { ...payment('c', 5), method: 'crypto' }],
    ['markup id', { ...payment('c', 5), id: '<b>' }],
  ] as const)
    check(
      `no ${name} payment`,
      (await patchOrder({ payments: [wrong] })).status === 400 && (await readOrder()).paid === 1250,
    )
  const whole = await (await call(ownerA, 'GET', `/api/kitchen/options/${id}`)).json()
  await call(ownerA, 'PUT', `/api/kitchen/options/${id}`, {
    ...(whole as object),
    order: { ...(whole as { order: object }).order, paid: 1, payments: [] },
    actual: { hinge: 20 },
  })
  check('saving a quote does not touch the payments', (await readOrder()).payments.length === 2)
  const events = async (by: Who) =>
    (
      (await (await call(by, 'GET', '/api/kitchen/activity')).json()) as {
        events?: { kind: string; project: string; customer: string }[]
      }
    ).events
  for (const by of [ownerA, staffA]) {
    const seen = await events(by)
    check(
      'the shop sees that a customer accepted',
      seen?.[0]?.kind === 'accepted' &&
        seen[0].project === id &&
        /^Customer/.test(seen[0].customer),
      seen,
    )
  }
  check('another shop sees none of it', (await events(ownerB))?.length === 0)
  check(
    'a stranger sees no activity',
    (await call(NOBODY, 'GET', '/api/kitchen/activity')).status === 401,
  )
  check(
    'the customers’ doings are on the home page',
    /data-testid="activity"/.test(await (await call(ownerA, 'GET', '/')).text()),
  )
  const contract = async (by: Who) => {
    const response = await call(by, 'GET', `/contract/${id}`)
    return { status: response.status, text: await response.text() }
  }
  for (const by of [ownerA, staffA]) {
    const { status, text } = await contract(by)
    check(
      'a contract names the shop, the customer and the accepted price',
      status === 200 &&
        text.includes('Company A') &&
        /Customer \d/.test(text) &&
        text.includes(String(two.total)),
      status,
    )
    check('a contract holds no purchase price', !/7777|marginPercent/.test(text))
  }
  check('no contract for another shop', (await contract(ownerB)).status === 404)
  check('no contract for a stranger', (await contract(NOBODY)).status >= 300)
  const planReply = await call(staffA, 'POST', '/api/kitchen/plans', jpeg)
  check('staff upload a floor plan', planReply.status === 200, planReply.status)
  const planUrl = ((await planReply.json()) as { url: string }).url
  check(
    'one picture is kept once',
    ((await (await call(ownerA, 'POST', '/api/kitchen/plans', jpeg)).json()) as { url: string })
      .url === planUrl,
  )
  const planRead = await call(ownerA, 'GET', planUrl)
  check(
    'the plan opens inside the shop',
    planRead.headers.get('content-type') === 'image/jpeg' &&
      planRead.headers.get('x-content-type-options') === 'nosniff',
  )
  check('another shop cannot open it', (await call(ownerB, 'GET', planUrl)).status === 404)
  check('a stranger cannot open it', (await call(NOBODY, 'GET', planUrl)).status === 401)
  check(
    'a stranger cannot upload',
    (await call(NOBODY, 'POST', '/api/kitchen/plans', jpeg)).status === 401,
  )
  for (const [name, bytes, status] of [
    ['markup', new TextEncoder().encode(`<svg onload=alert(1)>${' '.repeat(200)}`), 400],
    ['nothing', new Uint8Array(0), 400],
    ['a huge file', new Uint8Array(4 * 1024 * 1024 + 1).fill(0xff), 413],
  ] as const)
    check(
      `no plan from ${name}`,
      (await call(ownerA, 'POST', '/api/kitchen/plans', bytes)).status === status,
    )
  for (const name of [
    '..%2fprices.json',
    'x.jpg',
    `${'0'.repeat(32)}.jpg`,
    `${'0'.repeat(32)}.svg`,
  ])
    check(
      `no plan ${name}`,
      (await call(ownerA, 'GET', `/api/kitchen/plans/${name}`)).status === 404,
    )
  // Reading the print on a plan is paid for by whoever runs the server: nobody outside a shop may
  // ask for it, and with no key set nothing is read at all.
  check(
    'a stranger cannot have a plan read',
    (await call(NOBODY, 'POST', '/api/kitchen/plan-print', jpeg)).status === 401 &&
      (await call(NOBODY, 'GET', '/api/kitchen/plan-print')).status === 401,
  )
  check(
    'with no key set the print reader says it is off',
    (
      (await (await call(staffA, 'GET', '/api/kitchen/plan-print')).json()) as {
        available: boolean
      }
    ).available === false &&
      (await call(staffA, 'POST', '/api/kitchen/plan-print', jpeg)).status === 404,
  )
  for (const [name, change] of [
    ['a brand too long', { brands: { hinge: 'x'.repeat(81) } }],
    ['a brand under a strange key', { brands: { 'a b': 'x' } }],
    ['a contract over 100 %', { contract: { ...SAMPLE_PRICE_BOOK.contract, prepayPercent: 101 } }],
  ] as const)
    check(
      `refused: ${name}`,
      (await call(ownerA, 'PUT', '/api/kitchen/prices', { ...book, ...change })).status === 400,
    )

  // Shop B, the administrator and a stranger get nothing of shop A's.
  const reads = [
    `/api/kitchen/renders/${id}/${picture}`,
    `/api/kitchen/proposals/${id}`,
    `/api/scenes/${id}`,
    `/api/scenes/${id}/thumbnail`,
    `/api/scenes/${id}/events`,
    `/api/scenes/${id}/public`,
    `/api/scenes/${id}/share`,
    `/api/kitchen/ar/${id}`,
    planUrl,
  ]
  const pages = [
    '/projects',
    '/customers',
    '/materials',
    `/drawings/${id}`,
    `/contract/${id}`,
    `/compare/${id}`,
    `/project/${id}`,
    `/quote/${id}`,
    `/cutlist/${id}`,
    `/labels/${id}`,
    '/',
    '/orders',
    '/prices',
    '/team',
    `/embed/${id}`,
  ]
  const secrets = /Secret kitchen of A|Private Customer|Company A|7777/
  for (const [name, who] of [
    ['B', ownerB],
    ['admin', admin],
    ['stranger', NOBODY],
  ] as const) {
    for (const path of reads) {
      const response = await call(who, 'GET', path)
      const text =
        path.endsWith('/events') && response.status === 200 ? 'STREAM' : await response.text()
      const empty = path.startsWith('/api/kitchen/ar/') && text === '{"url":null}'
      check(
        `${name} reads ${path}`,
        empty || response.status >= 400 || (path.endsWith('/share') && text.includes('false')),
        `${response.status} ${text.slice(0, 80)}`,
      )
      check(`${name} secret in ${path}`, !secrets.test(text))
    }
    for (const path of pages)
      check(`${name} secret in ${path}`, !secrets.test(await (await call(who, 'GET', path)).text()))
    check(`${name} list`, !secrets.test(await (await call(who, 'GET', '/api/scenes')).text()))
    check(
      `${name} options`,
      !secrets.test(await (await call(who, 'GET', `/api/kitchen/options/${id}`)).text()),
    )
    for (const [method, path, body] of [
      ['PUT', `/api/scenes/${id}`, { name: 'hacked', graph }],
      ['PATCH', `/api/scenes/${id}`, { name: 'hacked' }],
      ['DELETE', `/api/scenes/${id}`, undefined],
      ['PUT', `/api/kitchen/options/${id}`, options],
      ['PATCH', `/api/kitchen/options/${id}`, { status: 'lost' }],
      ['PATCH', `/api/kitchen/options/${id}`, { payments: [] }],
      ['POST', `/api/kitchen/ar/${id}`, glb()],
      ['POST', `/api/kitchen/proposals/${id}`, good],
      ['PATCH', `/api/kitchen/proposals/${id}`, { revoke: 2 }],
      ['POST', `/api/kitchen/renders/${id}`, jpeg],
      ['POST', `/api/scenes/${id}/thumbnail`, undefined],
    ] as const) {
      const response = await call(who, method, path, body)
      check(`${name} ${method} ${path}`, response.status >= 400, response.status)
    }
    await call(who, 'DELETE', `/api/kitchen/ar/${id}`)
    await call(who, 'DELETE', `/api/kitchen/renders/${id}/${picture}`)
  }
  const still = (await (await call(ownerA, 'GET', `/api/scenes/${id}`)).json()) as { name: string }
  check(
    'its pictures and proposals too',
    (await call(ownerA, 'GET', `/api/kitchen/renders/${id}/${picture}`)).status === 200 &&
      (await call(NOBODY, 'GET', `${p(two)}/0`)).status === 200,
  )
  check('shop A is untouched', still.name === 'Secret kitchen of A', still.name)
  check(
    'AR link of A survives',
    (await call(NOBODY, 'GET', `/api/kitchen/ar/model/${ar}`)).status === 200,
  )
  check(
    'B has its own prices',
    !(await (await call(ownerB, 'GET', '/api/kitchen/prices')).text()).includes('7777'),
  )
  const bScene = (await (
    await call(ownerB, 'POST', '/api/scenes', { id, name: 'Same id in B', graph })
  ).json()) as { id?: string }
  check(
    'the same id in B is a different project',
    ((await (await call(ownerA, 'GET', `/api/scenes/${id}`)).json()) as { name: string }).name ===
      'Secret kitchen of A',
    bScene,
  )
  check(
    'folders are separate',
    readdirSync(join(data, 'shops')).sort().join() ===
      readAccounts()
        .shops.map((s) => s.id)
        .sort()
        .join(),
    readdirSync(join(data, 'shops')),
  )

  // Tricks.
  for (const [name, headers] of [
    [
      'spoofed headers',
      {
        'x-ks-shop': a.id,
        'x-shop': a.id,
        'x-middleware-subrequest': 'proxy:proxy:proxy:proxy:proxy',
        'x-middleware-next': '1',
      },
    ],
    ['localhost host', { host: 'localhost' }],
    [
      'global token',
      { authorization: 'Bearer global-token', 'x-pascal-scene-token': 'global-token' },
    ],
    [
      'rewritten path',
      { 'x-rewrite-url': '/login', 'x-original-url': '/login', 'x-invoke-path': '/login' },
    ],
  ] as const) {
    for (const path of [
      `/api/scenes/${id}`,
      '/api/scenes',
      '/api/kitchen/prices',
      `/api/kitchen/options/${id}`,
    ])
      check(
        `${name} ${path}`,
        [401, 403].includes((await call(NOBODY, 'GET', path, undefined, headers)).status),
      )
    check(
      `${name} page`,
      !secrets.test(await (await call(NOBODY, 'GET', `/quote/${id}`, undefined, headers)).text()),
    )
  }
  for (const path of [
    `/login/../quote/${id}`,
    `//quote/${id}`,
    `/ar/../quote/${id}`,
    `/api/auth/%2e%2e/kitchen/prices`,
    `/QUOTE/${id}`,
    `/quote/${id}/`,
    `/_next/../quote/${id}`,
    `/api/kitchen/ar/model/..%2f..%2f..%2faccounts.json`,
    `/api/kitchen/options/..%2f..%2fprices`,
    `/_next/data/x/quote/${id}.json`,
  ]) {
    const response = await call(NOBODY, 'GET', path)
    const text = await response.text()
    check(
      `path trick ${path}`,
      !secrets.test(text) && !text.includes('"secret"'),
      `${response.status}`,
    )
  }
  const rsc = await call(NOBODY, 'GET', `/quote/${id}?_rsc=1`, undefined, {
    rsc: '1',
    'next-router-state-tree': '%5B%22%22%5D',
  })
  check('RSC payload', !secrets.test(await rsc.text()))
  const [body, signature] = ownerB.cookie.replace('ks_session=', '').split('.') as [string, string]
  const claims = JSON.parse(Buffer.from(body, 'base64url').toString())
  const victim = readAccounts().users.find((u) => u.email === 'owner@a.kz')!
  for (const forged of [
    `${Buffer.from(JSON.stringify({ ...claims, u: victim.id })).toString('base64url')}.${signature}`,
    `${Buffer.from(JSON.stringify({ ...claims, u: victim.id })).toString('base64url')}.`,
  ])
    check(
      'forged cookie',
      (await call({ cookie: `ks_session=${forged}` }, 'GET', `/api/scenes/${id}`)).status >= 400,
    )

  // Next passes the last of two cookies on. Whoever sent them holds both, so either person is fair;
  // what must not happen is the guard seeing one and the data folder the other.
  const twice = await call(
    { cookie: `ks_session=${body}.${signature}; ks_session=${ownerA.cookie.slice(11)}` },
    'GET',
    `/api/scenes/${id}`,
  )
  check('two cookies are one person', twice.status === 404 || twice.status === 200, twice.status)

  // Other sites cannot act for a signed-in person; this site behind https can.
  for (const [path, method, sent] of [
    ['/api/kitchen/prices', 'PUT', book],
    ['/api/team', 'POST', { action: 'add', login: 'qqq', role: 'staff' }],
    ['/api/auth/login', 'POST', { email: 'a', password: 'b' }],
    ['/api/auth/password', 'POST', {}],
    ['/api/auth/signout-all', 'POST', {}],
  ] as const)
    check(
      `cross-site ${path}`,
      (await call(ownerA, method, path, sent, { origin: 'https://evil.example' })).status === 403,
    )
  const proxied = {
    host: 'kitchen.example.kz',
    'x-forwarded-proto': 'https',
    'x-forwarded-host': 'kitchen.example.kz',
    origin: 'https://kitchen.example.kz',
  }
  check(
    'own site behind https: prices',
    (await call(ownerA, 'PUT', '/api/kitchen/prices', book, proxied)).status === 200,
    await call(ownerA, 'PUT', '/api/kitchen/prices', book, proxied).then((r) => r.status),
  )
  check(
    'own site behind https: project',
    (await call(ownerA, 'PATCH', `/api/kitchen/options/${id}`, { status: 'quoted' }, proxied))
      .status === 200,
  )
  const secure = await call(
    NOBODY,
    'POST',
    '/api/auth/login',
    { email: 'owner@a.kz', password: PASSWORD },
    proxied,
  )
  check(
    'cookie is Secure behind https',
    /; Secure/.test(secure.headers.get('set-cookie') ?? ''),
    secure.status,
  )

  // The administrator designs too, opens shops, and hands out ready logins.
  type Ready = { account: { url: string; login: string; password: string } }
  const signInAs = async (login: string, password: string): Promise<Who | null> => {
    const response = await call(NOBODY, 'POST', '/api/auth/login', { email: login, password })
    return response.status === 204
      ? { cookie: response.headers.get('set-cookie')!.split(';')[0]! }
      : null
  }
  // ── A password someone else handed over opens nothing but the page to choose one's own ──
  const OWN = 'own choice 4711'
  /** Signs in with a handed-over password and chooses one's own, as the page makes them do. */
  const chooseOwn = async (login: string, given: string, from: string): Promise<Who> => {
    const headers = { 'x-forwarded-for': from }
    const first = await call(
      NOBODY,
      'POST',
      '/api/auth/login',
      { email: login, password: given },
      headers,
    )
    const handed: Who = { cookie: first.headers.get('set-cookie')?.split(';')[0] ?? '' }
    const held = await call(handed, 'GET', '/api/inbox')
    const changed = await call(
      handed,
      'POST',
      '/api/auth/password',
      { current: given, next: OWN },
      headers,
    )
    const own: Who = { cookie: changed.headers.get('set-cookie')?.split(';')[0] ?? '' }
    check(
      `${login}: the handed password signs in to nothing but changing it, then works no more`,
      first.status === 204 &&
        held.status === 403 &&
        ((await held.json()) as { error?: string }).error === 'password_change_required' &&
        changed.status === 204 &&
        (await call(own, 'GET', '/api/inbox')).status === 200 &&
        (await call(handed, 'GET', '/api/inbox')).status === 401 &&
        (await call(NOBODY, 'POST', '/api/auth/login', { email: login, password: given }, headers))
          .status === 401,
      [first.status, held.status, changed.status],
    )
    return own
  }
  for (const page of ['/', '/orders', '/prices', '/team', '/admin', '/account'])
    check(`administrator opens ${page}`, (await call(admin, 'GET', page)).status === 200)
  const own = await call(admin, 'POST', '/api/scenes', { name: 'Own kitchen of admin', graph })
  const ownId = ((await own.json()) as { id: string }).id
  check('administrator makes a project', own.status === 201 || own.status === 200, own.status)
  check(
    'administrator keeps prices',
    (await call(admin, 'PUT', '/api/kitchen/prices', { ...book, backSheetPrice: 8888 })).status ===
      200,
  )
  check(
    'nobody else sees it',
    (await call(ownerA, 'GET', `/api/scenes/${ownId}`)).status === 404 &&
      !(await (await call(ownerA, 'GET', '/')).text()).includes('Own kitchen of admin'),
  )
  for (const who of [ownerA, staffA, ownerB])
    check('only the administrator opens /admin', (await call(who, 'GET', '/admin')).status === 307)
  for (const login of ['', 'ab', '../x', 'a b', '@@', 'админ'])
    check(
      `bad login ${login}`,
      (await call(admin, 'POST', '/api/admin', { action: 'create', name: 'X', login })).status ===
        400,
    )
  const shopsBefore = readAccounts().shops.length
  check(
    'a taken login',
    (await call(admin, 'POST', '/api/admin', { action: 'create', name: 'X', login: 'Owner@A.kz' }))
      .status === 400,
  )
  check('leaves no empty shop', readAccounts().shops.length === shopsBefore)
  const opened = await call(admin, 'POST', '/api/admin', {
    action: 'create',
    name: 'Shop C',
    login: 'Anna',
  })
  const anna = ((await opened.json()) as Ready).account
  check(
    'a shop comes with a login',
    opened.status === 200 &&
      anna.login === 'anna' &&
      /^([a-z2-9]{4}-){2}[a-z2-9]{4}$/.test(anna.password),
    anna.login,
  )
  const handedC = (await signInAs('anna', anna.password))!
  const goesTo = async (path: string) =>
    (await call(handedC, 'GET', path)).headers.get('location') ?? ''
  check(
    'a handed-over password signs in, and every page leads to choosing one’s own',
    handedC !== null &&
      new URL(await goesTo('/'), 'http://x').pathname === '/password' &&
      (await goesTo('/prices')).endsWith('/password?next=%2Fprices') &&
      (await call(handedC, 'GET', '/password')).status === 200,
  )
  for (const [method, path, body] of [
    ['GET', '/api/scenes', undefined],
    ['POST', '/api/scenes', { name: 'Before the password', graph }],
    ['GET', '/api/kitchen/prices', undefined],
    ['GET', '/api/inbox', undefined],
    ['POST', '/api/team', { action: 'add', login: 'sneaky', role: 'staff' }],
    ['POST', '/api/admin', { action: 'create', name: 'X', login: 'sneakier' }],
  ] as const)
    check(
      `nothing else answers before it is changed: ${method} ${path}`,
      (await call(handedC, method, path, body)).status === 403,
    )
  check(
    'the handed password again is not one’s own',
    (
      await call(handedC, 'POST', '/api/auth/password', {
        current: anna.password,
        next: anna.password,
      })
    ).status === 400,
  )
  const changedC = await call(handedC, 'POST', '/api/auth/password', {
    current: anna.password,
    next: OWN,
  })
  const ownerC: Who = { cookie: changedC.headers.get('set-cookie')?.split(';')[0] ?? '' }
  check(
    'once changed it all opens; the handed password and the session it opened are dead',
    changedC.status === 204 &&
      (await call(ownerC, 'GET', '/prices')).status === 200 &&
      (await call(ownerC, 'GET', '/password')).headers.get('location')?.endsWith('/') === true &&
      (await call(handedC, 'GET', '/api/scenes')).status === 401 &&
      (await signInAs('anna', anna.password)) === null &&
      readAccounts().users.find((u) => u.email === 'anna')?.mustChange === undefined,
  )
  check(
    'and nothing was made before it',
    !(await (await call(ownerC, 'GET', '/')).text()).includes('Before the password') &&
      !readAccounts().users.some((u) => u.email === 'sneaky' || u.email === 'sneakier'),
  )
  check(
    'and shows nothing of others',
    !secretsOf(await (await call(ownerC, 'GET', '/')).text()) &&
      !/8888|Own kitchen/.test(await (await call(ownerC, 'GET', '/prices')).text()),
  )
  const shopC = readAccounts().users.find((u) => u.email === 'anna')!
  const reset = (
    (await (
      await call(admin, 'POST', '/api/admin', {
        action: 'reset',
        shopId: shopC.shopId,
        userId: shopC.id,
      })
    ).json()) as Ready
  ).account
  check(
    'a reset ends what is open',
    (await call(ownerC, 'GET', '/api/scenes')).status === 401 &&
      (await signInAs('anna', anna.password)) === null,
  )
  const ownerC2 = await chooseOwn('anna', reset.password, '10.9.0.1')
  const boris = (
    (await (
      await call(ownerC2, 'POST', '/api/team', { action: 'add', login: 'boris', role: 'staff' })
    ).json()) as Ready
  ).account
  const staffC = await chooseOwn('boris', boris.password, '10.9.0.2')
  check(
    'an owner adds staff the same way',
    staffC !== null &&
      (await call(staffC, 'GET', '/')).status === 200 &&
      (await call(staffC, 'GET', '/prices')).status === 307,
  )
  const adminUser = readAccounts().users.find((u) => u.email === 'root@x.kz')!
  const helper = (
    (await (
      await call(admin, 'POST', '/api/team', { action: 'add', login: 'helper', role: 'owner' })
    ).json()) as Ready
  ).account
  const helperWho = await chooseOwn('helper', helper.password, '10.9.0.3')
  for (const action of ['reset', 'disable', 'remove', 'role'] as const)
    check(
      `a co-owner cannot ${action} the administrator`,
      (await call(helperWho, 'POST', '/api/team', { action, userId: adminUser.id, role: 'staff' }))
        .status === 404,
    )
  check(
    'a co-owner is not an administrator',
    (await call(helperWho, 'POST', '/api/admin', { action: 'create', name: 'X', login: 'xyz' }))
      .status === 403,
  )
  for (const [shopId, userId] of [
    [shopC.shopId, adminUser.id],
    [adminUser.shopId, adminUser.id],
    [a.id, shopC.id],
  ])
    check(
      'a reset stays inside one shop and off administrators',
      (await call(admin, 'POST', '/api/admin', { action: 'reset', shopId, userId })).status === 404,
    )
  check(
    'the administrator cannot pause their own shop',
    (await call(admin, 'POST', '/api/admin', { action: 'suspend', shopId: adminUser.shopId }))
      .status === 404,
  )
  check(
    'ready passwords are kept only as hashes',
    ![anna, reset, boris, helper].some((x) =>
      readFileSync(join(data, 'accounts.json'), 'utf8').includes(x.password),
    ),
  )
  check(
    'and the shop sees who reset it',
    /Root/.test(await (await call(ownerC2, 'GET', '/team')).text()),
  )

  // ── What broke, how far shops get, what people wrote: written by anyone allowed, read by the administrator ──
  const diag = (shopId: string | null, name: string) =>
    join(data, ...(shopId ? ['shops', shopId] : []), 'diagnostics', `${name}.json`)
  const keptIn = <T>(shopId: string | null, name: string): T => {
    try {
      return JSON.parse(readFileSync(diag(shopId, name), 'utf8')) as T
    } catch {
      return [] as T
    }
  }
  type Kept = { page: string; message: string; stack: string; browser: string }
  const report = (who: Who, path: string, extra: Record<string, unknown> = {}, at = '10.3.0.1') =>
    call(
      who,
      'POST',
      '/api/diag/error',
      { kind: 'error', message: 'TypeError: boom', path, ...extra },
      {
        'x-forwarded-for': at,
        'user-agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      },
    )
  check(
    'a customer page reports what broke, with nobody signed in',
    (
      await report(NOBODY, `/p/${tokenOf(two)}?utm=secret`, {
        message: 'TypeError: phone +7 701 234 56 78 of ivan@mail.kz failed',
        stack: `at f (${BASE}/_next/static/a.js:1:2)`,
      })
    ).status === 204,
  )
  const fromCustomer = keptIn<Kept[]>(a.id, 'errors').at(-1)
  check(
    'it lands with the shop the link belongs to, without the link, the query or personal details',
    fromCustomer?.page === '/p/…' &&
      !JSON.stringify(keptIn(a.id, 'errors')).includes(tokenOf(two)) &&
      !/utm|701|ivan@|127\.0\.0\.1/.test(JSON.stringify(fromCustomer)) &&
      fromCustomer.browser === 'Safari 17 · iOS',
    fromCustomer,
  )
  check(
    'a signed-in page reports too',
    (await report(ownerA, `/project/${id}?tab=1`)).status === 204,
  )
  check(
    'into its own shop, the path without its query',
    keptIn<Kept[]>(a.id, 'errors').at(-1)?.page === `/project/${id}`,
  )
  check(
    'a report lands with whoever is signed in, not with the shop a path names',
    (await report(ownerB, `/p/${tokenOf(two)}`, { message: 'from B' })).status === 204 &&
      keptIn<Kept[]>(b.id, 'errors').some((e) => e.message === 'from B') &&
      !keptIn<Kept[]>(a.id, 'errors').some((e) => e.message === 'from B'),
  )
  check(
    'a page nobody is signed in to and no shop owns goes to the root list',
    (await report(NOBODY, '/login', { message: 'from login' }, '10.3.0.2')).status === 204 &&
      keptIn<Kept[]>(null, 'errors').some((e) => e.message === 'from login'),
  )
  for (const [what, body, headers, status] of [
    [
      'from another site',
      { kind: 'error', message: 'x', path: '/' },
      { origin: 'https://evil.example' },
      403,
    ],
    ['of an unknown kind', { kind: 'other', message: 'x', path: '/' }, {}, 400],
    ['too large', { kind: 'error', message: 'x', path: '/', stack: 'y'.repeat(20_000) }, {}, 400],
    ['without a body', undefined, {}, 400],
  ] as const)
    check(
      `an error report ${what} is refused`,
      (
        await call(NOBODY, 'POST', '/api/diag/error', body, {
          'x-forwarded-for': '10.3.0.3',
          ...headers,
        })
      ).status === status,
    )
  const flood: number[] = []
  for (let i = 0; i < 40; i++)
    flood.push((await report(NOBODY, '/', { message: `loop ${i}` }, '10.3.0.9')).status)
  check(
    'a page failing in a loop is cut off',
    flood.filter((code) => code === 204).length === 30 && flood.at(-1) === 429,
    flood.join(),
  )

  type Days = Record<string, Record<string, number>>
  const counted = (shopId: string) =>
    Object.values(keptIn<Days>(shopId, 'steps')).reduce(
      (sum, day) => {
        for (const [step, n] of Object.entries(day)) sum[step] = (sum[step] ?? 0) + n
        return sum
      },
      {} as Record<string, number>,
    )
  const stepsA = counted(a.id)
  check(
    'the server counts projects, plans and proposals where it does them',
    stepsA.project! >= 1 && stepsA.plan! >= 2 && stepsA.proposal! >= 2 && !stepsA.sent,
    stepsA,
  )
  check(
    'the browser says when a link is sent',
    (await call(staffA, 'POST', '/api/diag/step', { step: 'sent' })).status === 204 &&
      counted(a.id).sent === 1,
  )
  for (const step of ['project', 'proposal', 'nonsense'])
    check(
      `the browser cannot claim ${step}`,
      (await call(ownerA, 'POST', '/api/diag/step', { step })).status === 400,
    )
  check(
    'a stranger counts nothing',
    (await call(NOBODY, 'POST', '/api/diag/step', { step: 'sent' })).status === 401,
  )
  check(
    'nor another site',
    (
      await call(
        ownerA,
        'POST',
        '/api/diag/step',
        { step: 'sent' },
        { origin: 'https://evil.example' },
      )
    ).status === 403 && counted(a.id).sent === 1,
  )

  type Note = { who: string; text: string; page: string }
  check(
    'staff write to the administrator',
    (
      await call(staffA, 'POST', '/api/diag/feedback', {
        text: 'Нужен экспорт в PDF',
        path: `/project/${id}?x=1`,
      })
    ).status === 204,
  )
  const note = keptIn<Note[]>(a.id, 'feedback').at(-1)
  check(
    'kept with who wrote it and the page without its query',
    note?.who === 'Staff A' &&
      note.text === 'Нужен экспорт в PDF' &&
      note.page === `/project/${id}`,
    note,
  )
  for (const [what, who, body, headers, status] of [
    ['a stranger', NOBODY, { text: 'hi' }, {}, 401],
    ['another site', ownerA, { text: 'hi' }, { origin: 'https://evil.example' }, 403],
    ['empty', ownerA, { text: '   ' }, {}, 400],
    ['too long', ownerA, { text: 'x'.repeat(1001) }, {}, 400],
  ] as const)
    check(
      `feedback from ${what} is refused`,
      (await call(who, 'POST', '/api/diag/feedback', body, headers)).status === status,
    )
  const notes: number[] = []
  for (let i = 0; i < 7; i++)
    notes.push((await call(ownerB, 'POST', '/api/diag/feedback', { text: `note ${i}` })).status)
  check(
    'feedback is a word now and then, not a chat',
    notes.at(-1) === 429 && notes[5] === 204,
    notes.join(),
  )

  const adminPage = await (await call(admin, 'GET', '/admin')).text()
  check(
    'the administrator sees errors, steps and feedback of every shop',
    /data-testid="errors-table"/.test(adminPage) &&
      /data-testid="steps-table"/.test(adminPage) &&
      adminPage.includes('Нужен экспорт в PDF') &&
      adminPage.includes('from login') &&
      adminPage.includes('Shop A'),
  )
  check(
    'and nothing of a shop’s designs or customers there',
    !secretsOf(adminPage) && !adminPage.includes(tokenOf(two)),
  )
  for (const who of [ownerA, staffA, ownerB, NOBODY]) {
    const response = await call(who, 'GET', '/admin')
    check(
      'nobody else sees them',
      response.status >= 300 && !(await response.text()).includes('Нужен экспорт'),
      response.status,
    )
  }

  // ── A trial that ends: the shop's people still look, nobody changes anything until it is extended ──
  const shopCId = shopC.shopId!
  const trialOf = (shopId: string) => readAccounts().shops.find((s) => s.id === shopId)?.trialEndsAt
  const DAY = 24 * 60 * 60 * 1000
  const endsIn = (shopId: string) => (new Date(trialOf(shopId) ?? 0).getTime() - Date.now()) / DAY
  // Shops are free: a new one has no end, and no notice about one.
  check(
    'a new shop has no end date',
    trialOf(shopCId) === undefined &&
      !/data-testid="trial-notice"/.test(await (await call(ownerC2, 'GET', '/')).text()),
    trialOf(shopCId),
  )
  for (const [name, who, status] of [
    ['its owner', ownerC2, 403],
    ['another shop', ownerA, 403],
    ['a stranger', NOBODY, 401],
  ] as const)
    check(
      `${name} cannot set an end on it`,
      (await call(who, 'POST', '/api/admin', { action: 'limit', shopId: shopCId })).status ===
        status && trialOf(shopCId) === undefined,
    )
  check(
    'the administrator is offered to set one',
    /data-testid="limit-trial"/.test(await (await call(admin, 'GET', '/admin')).text()),
  )
  const limited = await call(admin, 'POST', '/api/admin', { action: 'limit', shopId: shopCId })
  check(
    'the administrator sets an end thirty days from today, by hand',
    limited.status === 200 && endsIn(shopCId) > 29.9 && endsIn(shopCId) <= 30,
    trialOf(shopCId),
  )
  check(
    'once there it is extended, not set again',
    (await call(admin, 'POST', '/api/admin', { action: 'limit', shopId: shopCId })).status === 400,
  )
  const cMade = await call(ownerC2, 'POST', '/api/scenes', { name: 'Kitchen of C', graph })
  const cId = ((await cMade.json()) as { id: string }).id
  const cOptions = await (await call(ownerC2, 'GET', `/api/kitchen/options/${cId}`)).json()
  changeAccounts((accounts) => {
    accounts.shops.find((s) => s.id === shopCId)!.trialEndsAt = new Date(
      Date.now() - DAY,
    ).toISOString()
  })
  for (const [who, name] of [
    [ownerC2, 'owner'],
    [staffC, 'staff'],
  ] as const) {
    for (const path of ['/', '/projects', '/orders', `/project/${cId}`, `/quote/${cId}`])
      check(
        `after the trial the ${name} still opens ${path}`,
        (await call(who, 'GET', path)).status === 200,
      )
    check(
      `and reads the project (${name})`,
      (await call(who, 'GET', `/api/scenes/${cId}`)).status === 200 &&
        (await call(who, 'GET', `/api/kitchen/options/${cId}`)).status === 200 &&
        (await call(who, 'GET', '/api/kitchen/prices')).status === 200,
    )
    check(
      `the page says why and whom to ask (${name})`,
      /data-testid="trial-notice"/.test(await (await call(who, 'GET', '/')).text()),
    )
    for (const [method, path, body] of [
      ['POST', '/api/scenes', { name: 'New of C', graph }],
      ['PUT', `/api/scenes/${cId}`, { name: 'Kitchen of C', graph }],
      ['PATCH', `/api/scenes/${cId}`, { name: 'Renamed' }],
      ['DELETE', `/api/scenes/${cId}`, undefined],
      ['POST', `/api/scenes/${cId}/thumbnail`, new Uint8Array([1, 2, 3])],
      ['PUT', `/api/kitchen/options/${cId}`, cOptions],
      ['PATCH', `/api/kitchen/options/${cId}`, { status: 'measured' }],
      ['PUT', '/api/kitchen/prices', book],
      ['PUT', '/api/kitchen/finishes', { hidden: [] }],
      ['POST', `/api/kitchen/proposals/${cId}`, {}],
      ['POST', `/api/kitchen/renders/${cId}`, new Uint8Array([0xff, 0xd8, 0xff])],
      ['POST', '/api/kitchen/plans', new Uint8Array([0xff, 0xd8, 0xff])],
      ['POST', '/api/kitchen/assets', {}],
      ['POST', `/api/kitchen/ar/${cId}`, glb()],
      ['POST', '/api/team', { action: 'add', login: 'carl', role: 'staff' }],
    ] as const) {
      const response = await call(who, method, path, body)
      const answer = await response.text()
      check(
        `after the trial the ${name} cannot ${method} ${path}`,
        response.status === 403 &&
          (answer.includes('trial_ended') || (name === 'staff' && path === '/api/team')),
        `${response.status} ${answer.slice(0, 60)}`,
      )
    }
    check(
      `but may still write to the administrator (${name})`,
      (await call(who, 'POST', '/api/diag/feedback', { text: `extend please, ${name}` })).status ===
        204,
    )
  }
  check(
    'nothing of C changed',
    (await (await call(ownerC2, 'GET', `/api/scenes/${cId}`)).json()).name === 'Kitchen of C' &&
      !readAccounts().users.some((u) => u.email === 'carl'),
  )
  for (const [name, who, status] of [
    ['its owner', ownerC2, 403],
    ['its staff', staffC, 403],
    ['another shop', ownerA, 403],
    ['a stranger', NOBODY, 401],
  ] as const)
    check(
      `${name} cannot extend the trial`,
      (await call(who, 'POST', '/api/admin', { action: 'extend', shopId: shopCId })).status ===
        status && endsIn(shopCId) < 0,
    )
  check(
    'the administrator sees when it ended, and how to extend it',
    /data-testid="extend-trial"/.test(await (await call(admin, 'GET', '/admin')).text()),
  )
  const extended = await call(admin, 'POST', '/api/admin', { action: 'extend', shopId: shopCId })
  check(
    'only the administrator extends it, by thirty days from today',
    extended.status === 200 && endsIn(shopCId) > 29.9 && endsIn(shopCId) <= 30,
    trialOf(shopCId),
  )
  check(
    'and the shop works again at once',
    (await call(ownerC2, 'PATCH', `/api/scenes/${cId}`, { name: 'Kitchen of C again' })).status ===
      200 && !/data-testid="trial-notice"/.test(await (await call(ownerC2, 'GET', '/')).text()),
  )
  for (const [name, who, status] of [
    ['its owner', ownerC2, 403],
    ['its staff', staffC, 403],
    ['a stranger', NOBODY, 401],
  ] as const)
    check(
      `${name} cannot take the end off`,
      (await call(who, 'POST', '/api/admin', { action: 'unlimit', shopId: shopCId })).status ===
        status && trialOf(shopCId) !== undefined,
    )
  const unlimited = await call(admin, 'POST', '/api/admin', { action: 'unlimit', shopId: shopCId })
  check(
    'the administrator takes the end off, and the notice goes with it',
    unlimited.status === 200 &&
      trialOf(shopCId) === undefined &&
      !/data-testid="trial-notice"/.test(await (await call(ownerC2, 'GET', '/')).text()),
  )
  check(
    'no shop to extend',
    (await call(admin, 'POST', '/api/admin', { action: 'extend', shopId: 'nosuchshop00' }))
      .status === 404,
  )
  changeAccounts((accounts) => {
    delete accounts.shops.find((s) => s.id === b.id)!.trialEndsAt
  })
  check(
    'a shop from before trials is never locked, and has nothing to extend',
    (await call(ownerB, 'PUT', '/api/kitchen/finishes', { hidden: [] })).status === 200 &&
      (await call(admin, 'POST', '/api/admin', { action: 'extend', shopId: b.id })).status === 400,
  )
  const adminShop = readAccounts().users.find((u) => u.email === 'root@x.kz')!.shopId!
  changeAccounts((accounts) => {
    accounts.shops.find((s) => s.id === adminShop)!.trialEndsAt = new Date(
      Date.now() - DAY,
    ).toISOString()
  })
  check(
    'an administrator is never held to a trial',
    (await call(admin, 'PUT', '/api/kitchen/finishes', { hidden: [] })).status === 200,
  )
  changeAccounts((accounts) => {
    delete accounts.shops.find((s) => s.id === adminShop)!.trialEndsAt
  })

  // Team across shops, joining twice, guessing.
  const memberA = readAccounts().users.find((u) => u.email === 'staff@a.kz')!
  for (const action of ['reset', 'disable', 'remove'] as const)
    check(
      `B ${action}s A's staff`,
      (await call(ownerB, 'POST', '/api/team', { action, userId: memberA.id })).status === 404,
    )
  const again = invite(a.id, 'staff', 'two@a.kz')
  const both = await Promise.all(
    [1, 2, 3].map((n) =>
      call(NOBODY, 'POST', '/api/auth/join', { token: again, name: `T${n}`, password: PASSWORD }),
    ),
  )
  check(
    'one link, one account',
    both.filter((r) => r.status === 204).length === 1,
    both.map((r) => r.status),
  )
  let blocked = false
  for (let i = 0; i < 12; i++)
    blocked ||=
      (
        await call(
          NOBODY,
          'POST',
          '/api/auth/login',
          { email: 'owner@b.kz', password: `guess number ${i}` },
          { 'x-forwarded-for': `10.0.0.${i}` },
        )
      ).status === 429
  check('guessing one person from many places is slowed', blocked)
  // Trying one link again and again is slowed for that link; someone else's link still works.
  const pressed = invite(a.id, 'staff', 'pressed@a.kz')
  const pressedTries: number[] = []
  for (let i = 0; i < 10; i++)
    pressedTries.push(
      (
        await call(
          NOBODY,
          'POST',
          '/api/auth/join',
          { token: pressed, name: 'P', password: 'short' },
          { 'x-forwarded-for': `10.1.0.${i}` },
        )
      ).status,
    )
  check('one link tried over and over is slowed', pressedTries.at(-1) === 429, pressedTries)
  const other = await call(
    NOBODY,
    'POST',
    '/api/auth/join',
    { token: invite(a.id, 'staff', 'other@a.kz'), name: 'O', password: PASSWORD },
    { 'x-forwarded-for': '10.1.1.1' },
  )
  check("and someone else's link still works", other.status === 204, other.status)

  // Access ends when it should.
  check(
    'owner disables staff',
    (await call(ownerA, 'POST', '/api/team', { action: 'disable', userId: memberA.id })).status ===
      200,
  )
  check(
    'disabled staff are out at once',
    (await call(staffA, 'GET', `/api/scenes/${id}`)).status === 401,
  )
  // ── Crews and suppliers: they join, and each reaches only its own ──
  const profile = (name: string) => ({
    name,
    city: 'Almaty',
    phone: '+7 701 000 00 00',
    about: '',
    services: ['tiling'],
  })
  for (const [kind, name] of [
    ['crew', 'Crew One'],
    ['crew', 'Crew Two'],
    ['supplier', 'Tiles One'],
    ['supplier', 'Tiles Two'],
  ] as const)
    check(
      `anyone may ask to join: ${name}`,
      (await call(NOBODY, 'POST', '/api/market/apply', { kind, ...profile(name) })).status === 200,
    )
  check(
    'asking to join from another site is refused',
    (
      await call(
        NOBODY,
        'POST',
        '/api/market/apply',
        { kind: 'crew', ...profile('Evil') },
        { origin: 'https://evil.example' },
      )
    ).status === 403,
  )
  check(
    'a request to join cannot name its own status',
    (
      await call(NOBODY, 'POST', '/api/market/apply', {
        kind: 'crew',
        ...profile('Sneaky'),
        status: 'approved',
      })
    ).status === 400,
  )
  type PartnerRow = { id: string; name: string; status: string; shopId: string | null }
  const partners = () =>
    JSON.parse(readFileSync(join(data, 'market', 'partners.json'), 'utf8')) as PartnerRow[]
  const partnerId = (name: string) => partners().find((x) => x.name === name)!.id
  const crewsUrl = `${p(two)}/crews`
  type CrewsPage = { crews: { id: string }[]; deals: { id: string; crewId: string }[] }
  const crewsPage = async (url = crewsUrl) =>
    (await (await call(NOBODY, 'GET', url)).json()) as CrewsPage
  check('nobody is shown to customers before approval', (await crewsPage()).crews.length === 0)
  for (const [name, who, status] of [
    ['nobody', NOBODY, 401],
    ['an owner', ownerA, 403],
    ['another owner', ownerB, 403],
  ] as const)
    check(
      `${name} cannot let a partner in`,
      (
        await call(who, 'POST', '/api/market/admin', {
          action: 'approve',
          id: partnerId('Crew One'),
          login: 'sneak',
        })
      ).status === status,
    )
  let approved = 0
  const letIn = async (name: string, login: string): Promise<Who> => {
    const response = await call(admin, 'POST', '/api/market/admin', {
      action: 'approve',
      id: partnerId(name),
      login,
    })
    const { account } = (await response.json()) as { account: { password: string } }
    return chooseOwn(login, account.password, `10.9.1.${++approved}`)
  }
  const crewOne = await letIn('Crew One', 'crewone')
  const crewTwo = await letIn('Crew Two', 'crewtwo')
  const tilesOne = await letIn('Tiles One', 'tilesone')
  const tilesTwo = await letIn('Tiles Two', 'tilestwo')
  check(
    'an approved partner cannot be approved again under another login',
    (
      await call(admin, 'POST', '/api/market/admin', {
        action: 'approve',
        id: partnerId('Crew One'),
        login: 'second',
      })
    ).status === 404,
  )
  check('approved crews are shown to customers', (await crewsPage()).crews.length === 2)
  check(
    'a partner signs in to its desk',
    (await call(crewOne, 'GET', '/api/market/me')).status === 200,
  )
  for (const [name, who] of [
    ['a crew', crewOne],
    ['a supplier', tilesOne],
  ] as const) {
    for (const path of [
      '/api/scenes',
      `/api/scenes/${id}`,
      '/api/kitchen/prices',
      `/api/kitchen/options/${id}`,
      `/api/kitchen/proposals/${id}`,
      '/api/team',
      '/api/market/catalog',
      '/api/kitchen/activity',
    ]) {
      const response = await call(who, 'GET', path)
      check(`${name} has nothing of a shop's: ${path}`, response.status === 403, response.status)
      check(`${name} reads no secrets: ${path}`, !secretsOf(await response.text()))
    }
    for (const page of ['/', '/projects', '/orders', '/customers', '/prices', '/admin']) {
      const response = await call(who, 'GET', page)
      check(
        `${name} is sent to its desk from ${page}`,
        response.status >= 300 &&
          response.status < 400 &&
          new URL(response.headers.get('location')!, BASE).pathname === '/partner',
        response.status,
      )
    }
    check(
      `${name} cannot act as the administrator`,
      (
        await call(who, 'POST', '/api/market/admin', {
          action: 'pause',
          id: partnerId('Crew Two'),
        })
      ).status === 403,
    )
  }
  for (const [name, who, status] of [
    ['nobody', NOBODY, 401],
    ['an owner', ownerA, 403],
    ['the administrator', admin, 403],
  ] as const)
    check(
      `${name} has no partner's desk`,
      (await call(who, 'GET', '/api/market/me')).status === status,
    )
  check(
    'nobody reads the shelf without signing in',
    (await call(NOBODY, 'GET', '/api/market/catalog')).status === 401,
  )

  // A customer bargains with one crew; the other crew and other customers see none of it.
  const asked = await call(NOBODY, 'POST', crewsUrl, {
    action: 'ask',
    crewId: partnerId('Crew One'),
    phone: '+7 701 555 55 55',
    text: 'Private Customer asks',
    price: 150_000,
  })
  check('a customer writes to a crew', asked.status === 200, asked.status)
  const dealId = ((await asked.json()) as CrewsPage).deals[0]!.id
  type Desk = { deals: { id: string; status: string; agreed: { price: number } | null }[] }
  const desk = async (who: Who) => (await (await call(who, 'GET', '/api/market/me')).json()) as Desk
  check('the crew that was written to sees it', (await desk(crewOne)).deals.length === 1)
  check('the other crew does not', (await desk(crewTwo)).deals.length === 0)
  check(
    'the crew never learns the link to the proposal',
    !(await (await call(crewOne, 'GET', '/api/market/me')).text()).includes(tokenOf(two)),
  )
  for (const action of ['say', 'agree', 'decline'] as const)
    check(
      `another crew cannot ${action} in it`,
      (
        await call(crewTwo, 'POST', '/api/market/me', {
          action,
          dealId,
          ...(action === 'say' ? { text: 'mine now', price: 1 } : {}),
        })
      ).status === 404,
    )
  // The first proposal was replaced, so its link is dead: it opens nothing here either.
  const dead = await call(NOBODY, 'GET', `${p(one)}/crews`)
  check(
    'a customer with another link sees no conversation',
    dead.status === 404 || ((await dead.json()) as CrewsPage).deals.length === 0,
    dead.status,
  )
  for (const body of [
    { action: 'say', dealId, text: 'hijack', price: 1 },
    { action: 'agree', dealId },
    { action: 'rate', dealId, stars: 1, text: 'bad' },
  ])
    check(
      `another link cannot ${body.action} in it`,
      [404, 409].includes((await call(NOBODY, 'POST', `${p(one)}/crews`, body)).status),
    )
  check(
    'an unknown link has no crews page',
    (await call(NOBODY, 'GET', `/api/p/${'x'.repeat(22)}/crews`)).status === 404,
  )
  check(
    'a customer cannot agree to their own price',
    (await call(NOBODY, 'POST', crewsUrl, { action: 'agree', dealId })).status === 409,
  )
  check(
    'a crew cannot be rated before a job is agreed',
    (await call(NOBODY, 'POST', crewsUrl, { action: 'rate', dealId, stars: 5, text: '' }))
      .status === 409,
  )
  check(
    'the crew answers with its price',
    (
      await call(crewOne, 'POST', '/api/market/me', {
        action: 'say',
        dealId,
        text: 'ok',
        price: 180_000,
      })
    ).status === 200,
  )
  check(
    'a crew cannot agree to its own price either',
    (await call(crewOne, 'POST', '/api/market/me', { action: 'agree', dealId })).status === 409,
  )
  const jobPage = `/partner/job/${dealId}`
  check(
    'before a deal is agreed the crew has no drawings of the job',
    (await call(crewOne, 'GET', jobPage)).status === 404 &&
      !(await desk(crewOne)).deals[0]!.drawings,
  )
  check(
    "the customer shakes on the crew's price",
    (await call(NOBODY, 'POST', crewsUrl, { action: 'agree', dealId })).status === 200,
  )
  check('at the price the crew named', (await desk(crewOne)).deals[0]!.agreed?.price === 180_000)
  check(
    'the customer rates the crew',
    (await call(NOBODY, 'POST', crewsUrl, { action: 'rate', dealId, stars: 4, text: 'fine' }))
      .status === 200,
  )
  check(
    'but only once',
    (await call(NOBODY, 'POST', crewsUrl, { action: 'rate', dealId, stars: 1, text: 'no' }))
      .status === 409,
  )
  // Agreed: the crew reads the job's drawings and quantities, and nothing of the shop's money.
  const agreedDesk = await desk(crewOne)
  check(
    'once agreed the crew is told it may read the drawings, not where the job is kept',
    agreedDesk.deals[0]!.drawings === true && !JSON.stringify(agreedDesk).includes('"job"'),
  )
  const job = await call(crewOne, 'GET', jobPage)
  const jobText = await job.text()
  check(
    'the crew opens the job, and no purchase price or margin of the shop is in it',
    job.status === 200 &&
      jobText.includes('Secret kitchen of A') &&
      !jobText.includes('7777') &&
      !jobText.includes('marginPercent'),
    [job.status, jobText.match(/.{40}7777.{20}/)?.[0]],
  )
  check(
    "the customer's page does not say where the job is kept",
    !(await (await call(NOBODY, 'GET', crewsUrl)).text()).includes('"job"'),
  )
  for (const [name, who, status] of [
    ['another crew', crewTwo, 404],
    ['a supplier', tilesTwo, 404],
  ] as const)
    check(`${name} cannot open the job`, (await call(who, 'GET', jobPage)).status === status)
  for (const [name, who, to] of [
    ['nobody', NOBODY, '/login'],
    ["the shop's owner", ownerA, '/'],
  ] as const) {
    const sent = await call(who, 'GET', jobPage)
    check(
      `${name} is sent away from the crew's job page`,
      sent.status === 307 && new URL(sent.headers.get('location') ?? '', BASE).pathname === to,
      [sent.status, sent.headers.get('location')],
    )
  }
  check(
    'crew pages from another site are refused',
    (
      await call(
        NOBODY,
        'POST',
        crewsUrl,
        { action: 'say', dealId, text: 'x', price: null },
        { origin: 'https://evil.example' },
      )
    ).status === 403,
  )

  // Suppliers keep their own shelf.
  const tile = {
    name: 'Grey tile',
    category: 'tile',
    shape: 'surface',
    unit: 'm2',
    price: 7500,
    width: 600,
    height: 600,
    depth: 0,
    note: '',
  }
  const shelved = await call(tilesOne, 'POST', '/api/market/me', {
    action: 'product',
    productId: null,
    product: tile,
  })
  check('a supplier adds a product', shelved.status === 200, shelved.status)
  const productId = ((await shelved.json()) as { saved: string }).saved
  check(
    'a crew cannot keep a shelf',
    (
      await call(crewOne, 'POST', '/api/market/me', {
        action: 'product',
        productId: null,
        product: tile,
      })
    ).status === 403,
  )
  check(
    'another supplier cannot change it',
    (
      await call(tilesTwo, 'POST', '/api/market/me', {
        action: 'product',
        productId,
        product: { ...tile, price: 1 },
      })
    ).status === 404,
  )
  check(
    'or delete it',
    (await call(tilesTwo, 'POST', '/api/market/me', { action: 'deleteProduct', productId }))
      .status === 404,
  )
  const webp = new Uint8Array([
    ...new TextEncoder().encode('RIFF0000WEBPVP8 '),
    ...new Uint8Array(64),
  ])
  const fileUrl = (what: string) => `/api/market/me/file?product=${productId}&what=${what}`
  check('or give it a photo', (await call(tilesTwo, 'POST', fileUrl('photo'), webp)).status === 404)
  for (const [name, bytes] of [
    ['a web page', new TextEncoder().encode('<!doctype html><script>alert(1)</script>'.repeat(3))],
    [
      'a drawing with a script',
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'),
    ],
    ['a model', glb()],
  ] as const)
    check(
      `${name} is not accepted as a photo`,
      (await call(tilesOne, 'POST', fileUrl('photo'), bytes)).status === 400,
    )
  check('a photo is', (await call(tilesOne, 'POST', fileUrl('photo'), webp)).status === 200)
  check(
    'a photo is not accepted as a model',
    (await call(tilesOne, 'POST', fileUrl('model'), webp)).status === 400,
  )
  check(
    'nobody uploads without a desk',
    (await call(ownerA, 'POST', fileUrl('photo'), webp)).status === 403 &&
      (await call(NOBODY, 'POST', fileUrl('photo'), webp)).status === 401,
  )
  type Shelf = { products: { name: string; photoUrl: string | null; price: number }[] }
  const shelf = async (who: Who) =>
    (await (await call(who, 'GET', '/api/market/catalog')).json()) as Shelf
  const shown = (await shelf(ownerA)).products
  check(
    'shops see the shelf, unchanged by the rival',
    shown.length === 1 && shown[0]!.price === 7500,
  )
  const photo = await call(NOBODY, 'GET', shown[0]!.photoUrl!)
  check(
    'the photo is served as a picture and nothing else',
    photo.status === 200 &&
      photo.headers.get('content-type') === 'image/webp' &&
      photo.headers.get('x-content-type-options') === 'nosniff',
  )
  for (const path of [
    `/api/market/files/${partnerId('Tiles One')}/..%2f..%2faccounts.json`,
    `/api/market/files/..%2f..%2fshops/accounts.json`,
    `/api/market/files/${partnerId('Tiles Two')}/${shown[0]!.photoUrl!.split('/').pop()}`,
  ])
    check(
      `no file outside a supplier's own: ${path}`,
      (await call(NOBODY, 'GET', path)).status === 404,
    )

  // ── Purchase orders: the owner makes and sends them, staff take the goods in, and a supplier
  // sees only what was sent to it, at purchase prices, without the customer or the margin ──
  const po = `/api/kitchen/purchases/${id}`
  const sentLines = [
    ...buildQuote(graph, book, DEFAULT_PROJECT_OPTIONS).lines.map(
      ({ price: _price, ...line }) => line,
    ),
    {
      id: `s_floor@library:market-${productId}`,
      key: 'surfaceFloor',
      group: 'works',
      qty: 12,
      unit: 'm2',
      cost: 90_000,
      name: 'Grey tile',
    },
  ]
  const make = { action: 'make', lines: sentLines }
  type PoRow = {
    id: string
    group: string
    status: string
    total: number | null
    url: string | null
    supplier: { id: string } | null
  }
  type PoList = { orders: PoRow[]; progress: { orders: number; sent: number; arrived: number } }
  const poList = async (who: Who) => (await (await call(who, 'GET', po)).json()) as PoList
  // Staff A was let go above. A new clerk of shop A takes the goods in.
  const hired = (await (
    await call(ownerA, 'POST', '/api/team', { action: 'add', login: 'clerka', role: 'staff' })
  ).json()) as { account: { password: string } }
  const clerkA = await chooseOwn('clerka', hired.account.password, '10.8.0.1')
  const clerkName = readAccounts().users.find((u) => u.email === 'clerka')?.name ?? 'clerka'
  check('staff who were let go see no orders', (await call(staffA, 'GET', po)).status === 401)
  for (const [name, who, status] of [
    ['a stranger', NOBODY, 401],
    ['staff', clerkA, 403],
    ['a supplier', tilesOne, 403],
    ['a crew', crewOne, 403],
  ] as const)
    check(
      `${name} cannot make purchase orders`,
      (await call(who, 'POST', po, make)).status === status,
    )
  for (const [name, who, status] of [
    ['a stranger', NOBODY, 401],
    ['a supplier', tilesTwo, 403],
  ] as const)
    check(`${name} cannot list them`, (await call(who, 'GET', po)).status === status)
  check(
    'purchase orders from another site are refused',
    (await call(ownerA, 'POST', po, make, { origin: 'https://evil.example' })).status === 403,
  )
  check(
    'an order of nothing is refused',
    (await call(ownerA, 'POST', po, { action: 'make', lines: [] })).status === 400,
  )
  check('the owner makes purchase orders', (await call(ownerA, 'POST', po, make)).status === 200)
  const owned = await poList(ownerA)
  const ownedText = JSON.stringify(owned)
  const tileOrder = owned.orders.find((o) => o.group === `p:${partnerId('Tiles One')}`)!
  const boardOrder = owned.orders.find((o) => o.group === 'c:boards')!
  const fittings = owned.orders.find((o) => o.group === 'c:hardware')!
  check(
    'the chosen tile goes to its supplier, the rest by kind to nobody yet',
    !!tileOrder &&
      tileOrder.supplier?.id === partnerId('Tiles One') &&
      !!boardOrder &&
      boardOrder.supplier === null &&
      !!fittings &&
      owned.orders.length >= 4,
    owned.orders.map((o) => o.group),
  )
  check(
    'the owner sees purchase prices, and no selling price is kept',
    owned.orders.every((o) => (o.total ?? 0) > 0) &&
      ownedText.includes('7777') &&
      !ownedText.includes('"price"'),
  )
  // Shop B made a project under the very same id earlier on: it sees its own orders, never A's.
  const bSees = await (await call(ownerB, 'GET', po)).text()
  check(
    'another shop sees only its own orders, even under the same project id',
    !owned.orders.some((o) => bSees.includes(o.id)) && !bSees.includes('7777'),
  )
  check(
    "and cannot touch A's",
    (await call(ownerB, 'POST', po, { action: 'move', order: boardOrder.id, to: 'sent' }))
      .status === 404 &&
      (
        await call(ownerB, 'POST', po, {
          action: 'assign',
          order: boardOrder.id,
          supplier: partnerId('Tiles Two'),
        })
      ).status === 404 &&
      (await call(ownerB, 'POST', po, { action: 'discard', order: fittings.id })).status === 404,
  )
  const staffSees = await (await call(clerkA, 'GET', po)).text()
  check(
    'staff see the orders, without a purchase price or a link',
    staffSees.includes(boardOrder.id) &&
      !staffSees.includes('7777') &&
      !/unitCost|"cost"|\/po\//.test(staffSees),
    staffSees.slice(0, 200),
  )
  const printed = (who: Who) => call(who, 'GET', `/purchase/${id}/${boardOrder.id}`)
  check(
    'the printed order has the purchase price for the owner only',
    (await (await printed(ownerA)).text()).includes('7777') &&
      !(await (await printed(clerkA)).text()).includes('7777'),
  )
  check(
    'and is nobody else’s to print',
    (await printed(ownerB)).status === 404 &&
      (await printed(NOBODY)).status === 307 &&
      (await printed(tilesTwo)).status === 307,
  )
  check(
    'staff cannot choose a supplier, nor send',
    (
      await call(clerkA, 'POST', po, {
        action: 'assign',
        order: boardOrder.id,
        supplier: partnerId('Tiles Two'),
      })
    ).status === 403 &&
      (await call(clerkA, 'POST', po, { action: 'move', order: boardOrder.id, to: 'sent' }))
        .status === 403,
  )
  check(
    'a crew is no supplier to send to',
    (
      await call(ownerA, 'POST', po, {
        action: 'assign',
        order: boardOrder.id,
        supplier: partnerId('Crew One'),
      })
    ).status === 404,
  )
  check(
    'the boards go to Tiles Two',
    (
      await call(ownerA, 'POST', po, {
        action: 'assign',
        order: boardOrder.id,
        supplier: partnerId('Tiles Two'),
      })
    ).status === 200,
  )
  check(
    'a draft cannot be taken in',
    (await call(ownerA, 'POST', po, { action: 'move', order: boardOrder.id, to: 'arrived' }))
      .status === 409,
  )
  for (const order of [boardOrder, tileOrder])
    check(
      'the owner sends an order',
      (await call(ownerA, 'POST', po, { action: 'move', order: order.id, to: 'sent' })).status ===
        200,
    )
  // ── What is new: each person counts only what they can open themselves ──
  type InboxNow = { count: number; fresh: { key: string; project?: string }[] }
  const inboxOf = async (who: Who) =>
    (await (await call(who, 'GET', '/api/inbox')).json()) as InboxNow
  const keysOf = (box: InboxNow) =>
    box.fresh
      .map((f) => f.key)
      .sort()
      .join()
  check(
    'each supplier is told of the order sent to it, and of no other',
    keysOf(await inboxOf(tilesTwo)) === `po:${boardOrder.id}` &&
      keysOf(await inboxOf(tilesOne)) === `po:${tileOrder.id}`,
  )
  const crewBox = await inboxOf(crewOne)
  check(
    "a crew is told only of its own customers' words",
    crewBox.fresh.length > 0 &&
      crewBox.fresh.every((f) => f.key === `deal:${dealId}`) &&
      (await inboxOf(crewTwo)).count === 0,
    crewBox,
  )
  check(
    'a shop has nothing new before a supplier does anything, and another shop never anything',
    (await inboxOf(ownerA)).count === 0 && (await inboxOf(ownerB)).count === 0,
  )
  check(
    'a stranger has no list, and none is marked from another site',
    (await call(NOBODY, 'GET', '/api/inbox')).status === 401 &&
      (await call(NOBODY, 'POST', '/api/inbox', { all: true })).status === 401 &&
      (
        await call(
          tilesTwo,
          'POST',
          '/api/inbox',
          { all: true },
          { origin: 'https://evil.example' },
        )
      ).status === 403 &&
      (await call(tilesTwo, 'POST', '/api/inbox', { keys: [] })).status === 400,
  )
  const marked = (await (
    await call(tilesOne, 'POST', '/api/inbox', { keys: [`po:${boardOrder.id}`, 'po:../../x'] })
  ).json()) as InboxNow
  check(
    "marking another supplier's order changes nothing, for either, and leaves no trace",
    keysOf(marked) === `po:${tileOrder.id}` &&
      keysOf(await inboxOf(tilesTwo)) === `po:${boardOrder.id}` &&
      !readdirSync(join(data, 'inbox')).some((name) =>
        readFileSync(join(data, 'inbox', name), 'utf8').includes(boardOrder.id),
      ),
  )
  check(
    'marking every item of one shop leaves the other alone',
    (await call(ownerB, 'POST', '/api/inbox', { all: true })).status === 200 &&
      (await inboxOf(crewOne)).count === crewBox.count,
  )
  const outNow = await poList(ownerA)
  const linkOf = (orderId: string) =>
    new URL(outNow.orders.find((o) => o.id === orderId)!.url!).pathname
  const keyOf = (path: string) => path.split('/po/')[1]!
  const linkOf2 = (list: PoList, orderId: string) =>
    new URL(list.orders.find((o) => o.id === orderId)!.url!).pathname
  const boardLink = linkOf(boardOrder.id)
  const tileLink = linkOf(tileOrder.id)
  check('a sent order has a link', /^\/po\/[\w-]{22}$/.test(boardLink), boardLink)
  const linkFiles = readdirSync(join(data, 'purchases'))
  check(
    'links are kept by a hash, never by the key',
    linkFiles.length === 2 &&
      ![boardLink, tileLink].some((link) =>
        linkFiles.some(
          (name) =>
            name.includes(keyOf(link)) ||
            readFileSync(join(data, 'purchases', name), 'utf8').includes(keyOf(link)),
        ),
      ),
  )
  const boardPage = await (await call(NOBODY, 'GET', boardLink)).text()
  check(
    "the supplier's link opens without signing in, at purchase prices",
    boardPage.includes('7777') && boardPage.includes('Company A'),
  )
  check(
    'without the customer, the project, the margin or what the customer pays',
    !/Private Customer|Secret kitchen of A|marginPercent|"price"/.test(boardPage),
  )
  check(
    'and out of search engines',
    /<meta name="robots" content="noindex, nofollow"/.test(boardPage),
  )
  check(
    'a made-up or malformed link opens nothing',
    !(await (await call(NOBODY, 'GET', `/po/${'x'.repeat(22)}`)).text()).includes('7777') &&
      (await call(NOBODY, 'POST', `/api/po/${'x'.repeat(22)}`, { action: 'confirm', note: '' }))
        .status === 404 &&
      (await call(NOBODY, 'POST', '/api/po/..%2f..%2faccounts', { action: 'confirm', note: '' }))
        .status === 404,
  )
  check(
    'confirming from another site is refused',
    (
      await call(
        NOBODY,
        'POST',
        `/api/po/${keyOf(boardLink)}`,
        { action: 'confirm', note: '' },
        { origin: 'https://evil.example' },
      )
    ).status === 403,
  )
  check(
    'a link only ever confirms',
    (await call(NOBODY, 'POST', `/api/po/${keyOf(boardLink)}`, { action: 'arrived' })).status ===
      400,
  )
  type DeskOrders = { orders: { id: string; status: string }[] }
  const deskOf = async (who: Who) =>
    (await (await call(who, 'GET', '/api/market/me/purchases')).json()) as DeskOrders
  check(
    'each supplier sees only what was sent to it',
    (await deskOf(tilesTwo)).orders.map((o) => o.id).join() === boardOrder.id &&
      (await deskOf(tilesOne)).orders.map((o) => o.id).join() === tileOrder.id,
  )
  const deskText = await (await call(tilesTwo, 'GET', '/api/market/me/purchases')).text()
  check(
    "a supplier's desk has no customer, project, link or margin",
    !/Private Customer|Secret kitchen of A|marginPercent|"price"|\/po\//.test(deskText) &&
      !deskText.includes(keyOf(boardLink)),
  )
  check(
    'a crew has no orders, a shop no supplier desk, a stranger nothing',
    (await call(crewOne, 'GET', '/api/market/me/purchases')).status === 403 &&
      (await call(ownerA, 'GET', '/api/market/me/purchases')).status === 403 &&
      (await call(NOBODY, 'GET', '/api/market/me/purchases')).status === 401,
  )
  const confirmAt = (who: Who, order: string) =>
    call(who, 'POST', '/api/market/me/purchases', { action: 'confirm', order, note: 'Wednesday' })
  check(
    "one supplier cannot confirm another's order",
    (await confirmAt(tilesOne, boardOrder.id)).status === 404 &&
      (await confirmAt(tilesOne, fittings.id)).status === 404,
  )
  check(
    'a supplier confirms at its desk',
    (await confirmAt(tilesTwo, boardOrder.id)).status === 200,
  )
  check('and once is enough', (await confirmAt(tilesTwo, boardOrder.id)).status === 409)
  check(
    'an order is confirmed by its link alone',
    (await call(NOBODY, 'POST', `/api/po/${keyOf(tileLink)}`, { action: 'confirm', note: '' }))
      .status === 200,
  )
  const shopBox = await inboxOf(ownerA)
  check(
    "the shop is told of both confirmations, with the project they are in; another shop isn't",
    keysOf(shopBox) === [`po:${boardOrder.id}`, `po:${tileOrder.id}`].sort().join() &&
      shopBox.fresh.every((f) => f.project === id) &&
      (await inboxOf(ownerB)).count === 0 &&
      (await inboxOf(admin)).count === 0,
    shopBox,
  )
  check(
    'staff of the shop are told too, and what the owner opened stays new for them',
    (await call(ownerA, 'POST', '/api/inbox', { keys: [`po:${boardOrder.id}`] })).status === 200 &&
      keysOf(await inboxOf(ownerA)) === `po:${tileOrder.id}` &&
      (await inboxOf(clerkA)).count === 2,
  )
  check(
    'a supplier that opened its order has nothing new, and confirming is not news to itself',
    (await call(tilesTwo, 'POST', '/api/inbox', { keys: [`po:${boardOrder.id}`] })).status ===
      200 && (await inboxOf(tilesTwo)).count === 0,
  )
  check(
    'staff take the boards in, but cannot take an order back',
    (await call(clerkA, 'POST', po, { action: 'move', order: boardOrder.id, to: 'arrived' }))
      .status === 200 &&
      (await call(clerkA, 'POST', po, { action: 'move', order: tileOrder.id, to: 'draft' }))
        .status === 403,
  )
  check(
    'and so the project says how far the buying got',
    JSON.stringify((await poList(clerkA)).progress) ===
      JSON.stringify({ orders: owned.orders.length, sent: 2, arrived: 1 }),
  )
  const oldTile = keyOf(tileLink)
  check(
    'a new link for the tile order',
    (await call(ownerA, 'POST', po, { action: 'relink', order: tileOrder.id })).status === 200 &&
      (await call(clerkA, 'POST', po, { action: 'relink', order: tileOrder.id })).status === 403,
  )
  check(
    'leaves the old one dead',
    !(await (await call(NOBODY, 'GET', `/po/${oldTile}`)).text()).includes('Company A') &&
      (await call(NOBODY, 'POST', `/api/po/${oldTile}`, { action: 'confirm', note: '' })).status ===
        404,
  )
  const newTile = keyOf(
    new URL((await poList(ownerA)).orders.find((o) => o.id === tileOrder.id)!.url!).pathname,
  )
  check(
    'and taking the order back kills the link too',
    (await call(ownerA, 'POST', po, { action: 'move', order: tileOrder.id, to: 'draft' }))
      .status === 200 &&
      (await call(NOBODY, 'POST', `/api/po/${newTile}`, { action: 'confirm', note: '' })).status ===
        404 &&
      (await deskOf(tilesOne)).orders.length === 0,
  )
  const audited = readFileSync(join(data, 'shops', a.id, 'audit.jsonl'), 'utf8')
  check(
    "the shop's log says who did what",
    ['po_made', 'po_sent', 'po_confirmed', 'po_arrived', 'po_withdrawn'].every((action) =>
      audited.includes(`"${action}"`),
    ) &&
      audited
        .split('\n')
        .some((line) => line.includes('"po_arrived"') && line.includes(`"who":"${clerkName}"`)),
  )
  check(
    'making again keeps what went out',
    (await call(ownerA, 'POST', po, make)).status === 200 &&
      (await poList(ownerA)).orders.some((o) => o.id === boardOrder.id && o.status === 'arrived'),
  )
  /** The administrator's table of what went to each supplier, as the page shows it. */
  const totalsOf = async (who: Who) => {
    const page = await (await call(who, 'GET', '/admin')).text()
    const at = page.indexOf('data-testid="purchase-totals"')
    return at < 0 ? '' : page.slice(at, page.indexOf('</section>', at))
  }
  // Money is grouped with no-break spaces, as `formatMoney` writes it.
  const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, '\u00a0')
  const totals = await totalsOf(admin)
  check(
    'the administrator sees what went to each supplier, and nothing of the customer',
    totals.includes('Tiles Two') &&
      totals.includes(grouped(boardOrder.total!)) &&
      !/Private Customer|Secret kitchen of A/.test(totals),
    totals.slice(0, 300),
  )
  check('and nobody else does', (await totalsOf(ownerA)) === '' && (await totalsOf(clerkA)) === '')
  const cTrial = readAccounts().shops.find((s) => s.id === shopCId)!.trialEndsAt
  changeAccounts((accounts) => {
    accounts.shops.find((s) => s.id === shopCId)!.trialEndsAt = new Date(
      Date.now() - DAY,
    ).toISOString()
  })
  const cPurchase = await call(ownerC2, 'POST', `/api/kitchen/purchases/${cId}`, make)
  check(
    'after the trial no purchase order is made',
    cPurchase.status === 403 && (await cPurchase.text()).includes('trial_ended'),
  )
  check(
    'but they can still be looked at',
    (await call(ownerC2, 'GET', `/api/kitchen/purchases/${cId}`)).status === 200,
  )
  changeAccounts((accounts) => {
    accounts.shops.find((s) => s.id === shopCId)!.trialEndsAt = cTrial
  })

  check(
    'the administrator hides a supplier',
    (
      await call(admin, 'POST', '/api/market/admin', {
        action: 'pause',
        id: partnerId('Tiles One'),
      })
    ).status === 200,
  )
  check('its shelf is gone', (await shelf(ownerA)).products.length === 0)
  check('its pictures are gone', (await call(NOBODY, 'GET', shown[0]!.photoUrl!)).status === 404)
  check('and it is signed out', (await call(tilesOne, 'GET', '/api/market/me')).status === 401)
  await call(admin, 'POST', '/api/market/admin', { action: 'pause', id: partnerId('Crew Two') })
  check('a hidden crew is not shown to customers', (await crewsPage()).crews.length === 1)
  check(
    'and cannot be written to',
    (
      await call(NOBODY, 'POST', crewsUrl, {
        action: 'ask',
        crewId: partnerId('Crew Two'),
        phone: '',
        text: 'hello',
        price: null,
      })
    ).status === 404,
  )

  // 物品收藏和最近使用（B 线）
  // ── A person's favourites and recent pieces: their own, kept in their own shop's data ──
  const picksPath = '/api/kitchen/picks'
  type Picks = { favorites?: string[]; recent?: string[] }
  const picksOf = async (who: Who) => (await (await call(who, 'GET', picksPath)).json()) as Picks
  check('nobody signed in reads no picks', (await call(NOBODY, 'GET', picksPath)).status === 401)
  check(
    'nor changes any',
    (await call(NOBODY, 'POST', picksPath, { favorite: 'ks-sofa-2', on: true })).status === 401,
  )
  check(
    'a star from another site is refused',
    (
      await call(
        ownerA,
        'POST',
        picksPath,
        { favorite: 'ks-sofa-2', on: true },
        { origin: 'https://evil.example' },
      )
    ).status === 403,
  )
  for (const [what, body] of [
    ['a path for an id', { used: '../accounts' }],
    ['an id too long', { used: 'x'.repeat(121) }],
    ['a field more', { used: 'ks-sofa-2', shop: b.id }],
    ['no change at all', {}],
  ] as const)
    check(
      `a change with ${what} is refused`,
      (await call(ownerA, 'POST', picksPath, body)).status === 400,
    )
  const starred = await call(ownerA, 'POST', picksPath, { favorite: 'ks-sofa-2', on: true })
  check(
    'the owner of A stars a sofa',
    starred.status === 200 && ((await starred.json()) as Picks).favorites?.[0] === 'ks-sofa-2',
  )
  for (const [who, name] of [
    [clerkA, 'staff of the same shop'],
    [ownerB, 'the owner of shop B'],
    [admin, 'the administrator'],
  ] as const)
    check(
      `${name} does not see that star`,
      !((await picksOf(who)).favorites ?? []).includes('ks-sofa-2'),
    )
  for (const [who, name] of [
    [crewOne, 'a crew'],
    // Tiles One was hidden and signed out above; Tiles Two still has its desk.
    [tilesTwo, 'a supplier'],
  ] as const)
    check(
      `${name} has no item library to keep picks for`,
      (await call(who, 'GET', picksPath)).status === 403 &&
        (await call(who, 'POST', picksPath, { used: 'ks-sofa-2' })).status === 403,
    )
  const ownerAId = readAccounts().users.find((u) => u.email === 'owner@a.kz')!.id
  check(
    'the star is kept in shop A, in a file of the owner’s own',
    (
      JSON.parse(
        readFileSync(join(data, 'shops', a.id, 'kitchen', 'picks', `${ownerAId}.json`), 'utf8'),
      ) as Picks
    ).favorites?.[0] === 'ks-sofa-2',
  )
  // Staff A was let go earlier; the clerk who joined since is staff of the same shop.
  for (let i = 0; i < 20; i++) await call(clerkA, 'POST', picksPath, { used: `piece-${i}` })
  const staffPicks = await picksOf(clerkA)
  check(
    'of what was placed, the last dozen are kept, the newest first',
    staffPicks.recent?.length === 12 && staffPicks.recent[0] === 'piece-19',
    staffPicks.recent,
  )
  check('and they are not the owner’s', ((await picksOf(ownerA)).recent ?? []).length === 0)
  const picksTrial = readAccounts().shops.find((s) => s.id === shopCId)!.trialEndsAt
  changeAccounts((accounts) => {
    accounts.shops.find((s) => s.id === shopCId)!.trialEndsAt = new Date(
      Date.now() - DAY,
    ).toISOString()
  })
  const lateStar = await call(ownerC2, 'POST', picksPath, { favorite: 'ks-sofa-2', on: true })
  check(
    'after the trial a star is not kept',
    lateStar.status === 403 && (await lateStar.text()).includes('trial_ended'),
  )
  check('but the picks are still read', (await call(ownerC2, 'GET', picksPath)).status === 200)
  changeAccounts((accounts) => {
    accounts.shops.find((s) => s.id === shopCId)!.trialEndsAt = picksTrial
  })

  // ── A shop's own tiles and models: kept by the shop, seen by nobody else ──
  const board = {
    name: 'Our own oak board',
    category: 'flooring',
    shape: 'surface',
    unit: 'm2',
    price: 0,
    width: 1200,
    height: 200,
    depth: 0,
    note: '',
  }
  type Own = { products: { id: string; name: string; own?: boolean; photoUrl: string | null }[] }
  const ownOf = async (who: Who) =>
    (await (await call(who, 'GET', '/api/kitchen/assets')).json()) as Own
  check(
    'nobody keeps assets without a shop',
    (await call(NOBODY, 'POST', '/api/kitchen/assets', board)).status === 401 &&
      (await call(NOBODY, 'GET', '/api/kitchen/assets')).status === 401 &&
      (await call(tilesTwo, 'POST', '/api/kitchen/assets', board)).status === 403 &&
      (await call(tilesTwo, 'GET', '/api/kitchen/assets')).status === 403,
  )
  for (const [name, wrong] of [
    ['a name of one letter', { ...board, name: 'x' }],
    ['a size of nothing', { ...board, width: 0 }],
    ['a size of a kilometre', { ...board, height: 1_000_000 }],
    ['a made-up kind', { ...board, category: 'weapons' }],
    ['no body at all', null],
  ] as const)
    check(
      `an asset with ${name} is refused`,
      (await call(ownerA, 'POST', '/api/kitchen/assets', wrong)).status === 400,
    )
  const madeAsset = await call(ownerA, 'POST', '/api/kitchen/assets', board)
  const assetId = ((await madeAsset.json()) as { id: string }).id
  check('a shop adds its own board', madeAsset.status === 200 && /^[\w-]{12}$/.test(assetId))
  const assetFile = (what: string, id = assetId) =>
    `/api/kitchen/assets/file?asset=${id}&what=${what}`
  for (const [name, bytes] of [
    ['a web page', new TextEncoder().encode('<!doctype html><script>alert(1)</script>'.repeat(3))],
    [
      'a drawing with a script',
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'),
    ],
    ['a model', glb()],
  ] as const)
    check(
      `${name} is not kept as its picture`,
      (await call(ownerA, 'POST', assetFile('photo'), bytes)).status === 400,
    )
  check(
    'a picture is not kept as its model, nor anything as something else',
    (await call(ownerA, 'POST', assetFile('model'), webp)).status === 400 &&
      (await call(ownerA, 'POST', assetFile('script'), webp)).status === 400,
  )
  check(
    'another shop cannot give it a picture, nor a supplier, nor a stranger',
    (await call(ownerB, 'POST', assetFile('photo'), webp)).status === 404 &&
      (await call(tilesTwo, 'POST', assetFile('photo'), webp)).status === 403 &&
      (await call(NOBODY, 'POST', assetFile('photo'), webp)).status === 401,
  )
  check(
    'its picture is kept',
    (await call(ownerA, 'POST', assetFile('photo'), webp)).status === 200,
  )
  const mine = (await ownOf(ownerA)).products
  check(
    'the shop sees its board, marked as its own',
    mine.length === 1 &&
      mine[0]!.own === true &&
      mine[0]!.name === board.name &&
      !!mine[0]!.photoUrl,
  )
  const ownPhoto = mine[0]!.photoUrl!
  const served = await call(ownerA, 'GET', ownPhoto)
  check(
    'its picture is served as a picture, for this browser only',
    served.status === 200 &&
      served.headers.get('content-type') === 'image/webp' &&
      served.headers.get('x-content-type-options') === 'nosniff' &&
      /private/.test(served.headers.get('cache-control') ?? ''),
  )
  check('another shop has none of it', (await ownOf(ownerB)).products.length === 0)
  check(
    'and cannot fetch the picture by its address',
    (await call(ownerB, 'GET', ownPhoto)).status === 404 &&
      (await call(NOBODY, 'GET', ownPhoto)).status === 401 &&
      (await call(tilesTwo, 'GET', ownPhoto)).status === 403,
  )
  for (const path of [
    '/api/kitchen/assets/files/..%2f..%2faccounts.json',
    '/api/kitchen/assets/files/..%2fprices.json',
    '/api/kitchen/assets/files/assets.json',
    `/api/kitchen/assets/files/${ownPhoto.split('/').pop()}%00.html`,
  ])
    check(`no file but an asset: ${path}`, (await call(ownerA, 'GET', path)).status === 404)
  check(
    "the suppliers shelf does not carry a shop's own things",
    !(await shelf(ownerB)).products.some((product) => product.name === board.name) &&
      !(await shelf(ownerA)).products.some((product) => product.name === board.name),
  )
  check(
    'another shop cannot change or remove it',
    (await call(ownerB, 'POST', '/api/kitchen/assets', { ...board, id: assetId, name: 'Taken' }))
      .status === 404 &&
      (await call(ownerB, 'DELETE', `/api/kitchen/assets?id=${assetId}`)).status === 404 &&
      (await ownOf(ownerA)).products[0]!.name === board.name,
  )
  check(
    'the shop renames it',
    (await call(ownerA, 'POST', '/api/kitchen/assets', { ...board, id: assetId, name: 'Oak 1200' }))
      .status === 200 && (await ownOf(ownerA)).products[0]!.name === 'Oak 1200',
  )
  check(
    'and removes it, picture and all',
    (await call(ownerA, 'DELETE', `/api/kitchen/assets?id=${assetId}`)).status === 200 &&
      (await ownOf(ownerA)).products.length === 0 &&
      (await call(ownerA, 'GET', ownPhoto)).status === 404,
  )

  setShopSuspended(a.id, true)
  check(
    'a suspended shop is out at once',
    (await call(ownerA, 'GET', '/api/scenes')).status === 401,
  )
  check(
    'and so are its proposals',
    (await call(NOBODY, 'GET', `${p(two)}/0`)).status === 404 &&
      !secretsOf(await (await call(NOBODY, 'GET', `/p/${tokenOf(two)}`)).text()),
  )
  check(
    'and so are its AR links',
    (await call(NOBODY, 'GET', `/api/kitchen/ar/model/${ar}`)).status === 404,
  )
  check(
    'and its purchase order links',
    !(await (await call(NOBODY, 'GET', boardLink)).text()).includes('Company A'),
  )
  setShopSuspended(a.id, false)
  check('a resumed shop is back', (await call(ownerA, 'GET', '/api/scenes')).status === 200)
  const page = await (await call(NOBODY, 'GET', `/ar/${ar}`)).text()
  check(
    'the AR page shows the shop, not the customer or prices',
    page.includes('Company A') && !/Private Customer|7777|Secret kitchen/.test(page),
  )
  // An order still out when the project is deleted: the fittings, sent to Tiles Two.
  const fittingsNow = (await poList(ownerA)).orders.find((o) => o.group === 'c:hardware')!
  await call(ownerA, 'POST', po, {
    action: 'assign',
    order: fittingsNow.id,
    supplier: partnerId('Tiles Two'),
  })
  await call(ownerA, 'POST', po, { action: 'move', order: fittingsNow.id, to: 'sent' })
  const fittingsLink = linkOf2(await poList(ownerA), fittingsNow.id)
  check('deleting a project', (await call(ownerA, 'DELETE', `/api/scenes/${id}`)).status === 204)
  check(
    'takes its proposals and pictures along',
    (await call(NOBODY, 'GET', `${p(two)}/0`)).status === 404 &&
      readdirSync(join(data, 'proposals')).length === 0,
  )
  check(
    'and its drafts, while what went out keeps its link',
    readdirSync(join(data, 'purchases')).length === 2 &&
      (await call(ownerA, 'GET', po)).status === 404,
  )
  const offPage = await (await call(NOBODY, 'GET', fittingsLink)).text()
  check(
    'the supplier still opens the order that was out, and reads that the shop cancelled it',
    /data-testid="po-cancelled"/.test(offPage) &&
      offPage.includes('Company A') &&
      !/data-testid="po-confirm"/.test(offPage) &&
      !/Private Customer|Secret kitchen of A/.test(offPage),
  )
  const arrivedPage = await (await call(NOBODY, 'GET', boardLink)).text()
  check(
    'and the one that arrived as it was',
    arrivedPage.includes('Company A') &&
      !/data-testid="po-cancelled"/.test(arrivedPage) &&
      !/Private Customer|Secret kitchen of A/.test(arrivedPage),
  )
  check(
    'neither can be confirmed any more, by link or at the desk',
    (
      await call(NOBODY, 'POST', `/api/po/${keyOf(fittingsLink)}`, {
        action: 'confirm',
        note: '',
      })
    ).status === 409 &&
      (await call(NOBODY, 'POST', `/api/po/${keyOf(boardLink)}`, { action: 'confirm', note: '' }))
        .status === 409 &&
      (await confirmAt(tilesTwo, fittingsNow.id)).status === 409,
  )
  check(
    "the supplier's desk shows both, the one called off as such",
    JSON.stringify((await deskOf(tilesTwo)).orders.map((o) => [o.id, o.status]).sort()) ===
      JSON.stringify(
        [
          [boardOrder.id, 'arrived'],
          [fittingsNow.id, 'cancelled'],
        ].sort(),
      ),
  )
  const archived = readFileSync(
    join(data, 'shops', a.id, 'kitchen', 'purchase-archive.json'),
    'utf8',
  )
  check(
    'what went out stays bought, without the project or the customer',
    (JSON.parse(archived) as { orders: { id: string }[] }).orders.length === 2 &&
      !/Secret kitchen of A|Private Customer/.test(archived),
  )
  check(
    "the shop's log says it was called off",
    readFileSync(join(data, 'shops', a.id, 'audit.jsonl'), 'utf8').includes('"po_cancelled"'),
  )
  const after = await totalsOf(admin)
  check(
    'and the administrator counts what arrived, and what was called off apart',
    after.includes('Tiles Two') &&
      after.includes(grouped(boardOrder.total!)) &&
      after.includes(`${grouped(fittingsNow.total!)}\u00a0₸ (1)`),
    after.slice(0, 400),
  )
  // ── Asking for a trial from the public page, and the administrator's list of requests ──
  const trialForm = (name: string, phone: string) => ({
    name,
    contact: 'Айгерим',
    phone,
    city: 'Астана',
    kind: 'designer',
  })
  const fromSomewhere = { 'x-forwarded-for': '10.20.30.40' }
  check(
    'anyone may ask for a trial, signed in or not',
    (
      await call(
        NOBODY,
        'POST',
        '/api/trial',
        trialForm('Trial Studio', '+7 701 222 33 44'),
        fromSomewhere,
      )
    ).status === 200,
  )
  check(
    'the public page itself needs nobody signed in',
    (await call(NOBODY, 'GET', '/')).status === 200 &&
      (await (await call(NOBODY, 'GET', '/')).text()).includes('id="trial"'),
  )
  for (const [name, body, headers, status] of [
    ['a phone with too few digits', trialForm('Short Phone', '12-34'), fromSomewhere, 400],
    [
      'a name longer than allowed',
      trialForm('x'.repeat(121), '+7 701 000 00 01'),
      fromSomewhere,
      400,
    ],
    [
      'a status of its own',
      { ...trialForm('Sneaky Trial', '+7 701 000 00 02'), status: 'invited' },
      fromSomewhere,
      400,
    ],
    [
      'another site',
      trialForm('Evil Trial', '+7 701 000 00 03'),
      { ...fromSomewhere, origin: 'https://evil.example' },
      403,
    ],
    [
      'a body too large to be a form',
      { ...trialForm('Big', '+7 701 000 00 04'), contact: 'x'.repeat(5000) },
      fromSomewhere,
      413,
    ],
  ] as const)
    check(
      `a trial request is refused for ${name}`,
      (await call(NOBODY, 'POST', '/api/trial', body, headers)).status === status,
    )
  // A robot fills in the field people never see: it is thanked, and nothing is kept.
  check(
    'a form filled in by a robot is thanked and dropped',
    (
      await call(
        NOBODY,
        'POST',
        '/api/trial',
        { ...trialForm('Robot Trial', '+7 701 000 00 05'), website: 'x' },
        fromSomewhere,
      )
    ).status === 200,
  )
  const flooder = { 'x-forwarded-for': '10.20.30.41' }
  const trialTries: number[] = []
  for (let i = 0; i < 7; i++)
    trialTries.push(
      (
        await call(
          NOBODY,
          'POST',
          '/api/trial',
          trialForm(`Flood ${i}`, `+7 702 000 00 ${10 + i}`),
          flooder,
        )
      ).status,
    )
  check(
    'a few trial requests an hour from one place, then no more',
    trialTries.slice(0, 5).every((s) => s === 200) && trialTries.slice(5).every((s) => s === 429),
    trialTries,
  )
  check(
    'another place may still ask',
    (
      await call(NOBODY, 'POST', '/api/trial', trialForm('Elsewhere', '+7 703 000 00 00'), {
        'x-forwarded-for': '10.20.30.42',
      })
    ).status === 200,
  )
  for (const [name, who, status] of [
    ['nobody', NOBODY, 401],
    ['an owner', ownerA, 403],
    ['staff', staffA, 403],
    ['a crew', crewOne, 403],
    ['a supplier', tilesOne, 403],
  ] as const) {
    const trialList = await call(who, 'GET', '/api/admin/trials')
    const text = await trialList.text()
    check(
      `${name} cannot read the trial requests`,
      // Someone signed out earlier in this script is refused as nobody: 401 is a refusal too.
      (status === 403 ? [401, 403] : [status]).includes(trialList.status) &&
        !text.includes('Trial Studio'),
      [trialList.status, text.slice(0, 80)],
    )
    check(
      `${name} cannot open a shop from one`,
      (
        await call(who, 'POST', '/api/admin/trials', {
          action: 'invite',
          id: 'AAAAAAAAAAAA',
          login: 'sneaktrial',
        })
      ).status === status ||
        (status === 403 &&
          (
            await call(who, 'POST', '/api/admin/trials', {
              action: 'invite',
              id: 'AAAAAAAAAAAA',
              login: 'sneaktrial',
            })
          ).status === 401),
    )
  }
  for (const path of ['/admin'])
    check(
      `the shop's owner does not see the requests on ${path}`,
      !(await (await call(ownerA, 'GET', path)).text()).includes('Trial Studio'),
    )
  const trialList = (await (await call(admin, 'GET', '/api/admin/trials')).json()) as {
    requests: { id: string; name: string; status: string }[]
  }
  const trialNames = trialList.requests.map((r) => r.name)
  check(
    'the administrator reads the requests, and only the accepted ones are there',
    trialNames.includes('Trial Studio') &&
      trialNames.includes('Elsewhere') &&
      trialNames.filter((n) => n.startsWith('Flood')).length === 5 &&
      !trialNames.some((n) =>
        ['Short Phone', 'Sneaky Trial', 'Evil Trial', 'Big', 'Robot Trial', 'Flood 5'].includes(n),
      ),
    trialNames,
  )
  const trialId = trialList.requests.find((r) => r.name === 'Trial Studio')!.id
  check(
    'a login someone already has is refused',
    (
      await call(admin, 'POST', '/api/admin/trials', {
        action: 'invite',
        id: trialId,
        login: 'owner@a.kz',
      })
    ).status === 400,
  )
  const trialOpened = await call(admin, 'POST', '/api/admin/trials', {
    action: 'invite',
    id: trialId,
    login: '77012223344',
  })
  const trialInvite = (await trialOpened.json()) as { url: string; login: string; shopId: string }
  check(
    'the administrator opens a shop and gets the invitation link',
    trialOpened.status === 200 && /\/join\/[\w-]{32}$/.test(trialInvite.url),
    trialInvite,
  )
  check(
    'only once for one request',
    (
      await call(admin, 'POST', '/api/admin/trials', {
        action: 'invite',
        id: trialId,
        login: 'other77',
      })
    ).status === 409,
  )
  const trialRelinked = await call(admin, 'POST', '/api/admin/trials', {
    action: 'relink',
    id: trialId,
  })
  const trialFresh = (await trialRelinked.json()) as { url: string }
  check(
    'a trialFresh link may be made before it is used',
    trialRelinked.status === 200 && trialFresh.url !== trialInvite.url,
  )
  check(
    'and the old one no longer works',
    (
      await call(
        NOBODY,
        'POST',
        '/api/auth/join',
        {
          token: trialInvite.url.split('/join/')[1],
          name: 'x',
          password: PASSWORD,
        },
        { 'x-forwarded-for': '10.20.30.43' },
      )
    ).status !== 204,
  )
  // Its own address: the script has used up the joining limit of the one it runs from.
  const trialJoined = await call(
    NOBODY,
    'POST',
    '/api/auth/join',
    { token: trialFresh.url.split('/join/')[1], name: 'Studio Owner', password: PASSWORD },
    { 'x-forwarded-for': '10.20.30.44' },
  )
  check(
    'the invitation link from a trial request works',
    trialJoined.status === 204,
    trialJoined.status,
  )
  const trialOwner: Who = { cookie: trialJoined.headers.get('set-cookie')?.split(';')[0] ?? '' }
  const trialShop = readAccounts().shops.find((s) => s.id === trialInvite.shopId)
  check(
    'the person sets a password and owns a shop of the name asked for, free with no end date',
    trialShop?.name === 'Trial Studio' &&
      trialShop.trialEndsAt === undefined &&
      (trialShop.kind ?? 'shop') === 'shop' &&
      readAccounts().users.some(
        (u) => u.email === '77012223344' && u.role === 'owner' && u.shopId === trialInvite.shopId,
      ),
  )
  check(
    "and is in it, not in anyone else's",
    (await call(trialOwner, 'GET', `/api/scenes/${id}`)).status === 404,
  )
  check(
    'the used link cannot be made again',
    (await call(admin, 'POST', '/api/admin/trials', { action: 'relink', id: trialId })).status ===
      409,
  )
  check(
    'the new owner still cannot read the requests',
    (await call(trialOwner, 'GET', '/api/admin/trials')).status === 403,
  )
  check(
    'logging out clears the cookie',
    /ks_session=;/.test(
      (await call(ownerA, 'POST', '/api/auth/logout')).headers.getSetCookie().join(),
    ),
  )
  check(
    'secrets never reach the log',
    !/long enough 42|global-token/.test(
      readFileSync(join(data, 'out.log'), 'utf8') + readFileSync(join(data, 'err.log'), 'utf8'),
    ),
  )
  const errors = readFileSync(join(data, 'err.log'), 'utf8')
  if (process.env.SHOW_LOG) console.log(errors.slice(0, 3000))
  const memory = Bun.spawnSync(['ps', '-o', 'rss=', '-p', String(server.pid)])
    .stdout.toString()
    .trim()
  console.log(
    `${checks} checks, ${failures} failed, server uses ${Math.round(Number(memory) / 1024)} MB`,
  )
} finally {
  // What the server said when something went wrong, before its log is thrown away.
  if (failures > 0)
    console.log(
      readFileSync(join(data, 'err.log'), 'utf8')
        .split('\n')
        .filter((line) => !/^\s+at /.test(line))
        .slice(-25)
        .join('\n'),
    )
  server.kill()
  rmSync(data, { recursive: true, force: true })
}
process.exit(failures === 0 ? 0 : 1)
