// What a shop does with the app, step by step, and what must be true after each step. Each
// scenario makes its own project, so they can run in any order and by themselves.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { acceptInvite, accounts, allStarts, housePanel, newDrawing, newHome, newKitchen, OUT, person, quotePanel, savedScene, signIn, sleep } from './lib.mjs'

const number = (text) => Number(String(text).replace(/[^\d]/g, ''))

/** Plays a film back in the page: how long and how wide it is, and a frame near each end. */
const played = (page, bytes) =>
  page.evaluate(async (base64) => {
    const video = document.createElement('video')
    video.muted = true
    video.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'video/mp4' }))
    await new Promise((done, fail) => {
      video.onloadedmetadata = done
      video.onerror = () => fail(new Error('the film does not open'))
    })
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 360
    const pen = canvas.getContext('2d')
    const at = async (time) => {
      video.currentTime = time
      await new Promise((done) => {
        video.onseeked = done
      })
      pen.drawImage(video, 0, 0, 640, 360)
      const [r, g, b] = pen.getImageData(320, 300, 1, 1).data
      return { rgb: [r, g, b], picture: canvas.toDataURL('image/jpeg', 0.85).split(',')[1] }
    }
    return { duration: video.duration, width: video.videoWidth, first: await at(1.5), last: await at(Math.max(0, video.duration - 1.5)) }
  }, bytes.toString('base64'))

/** A square picture drawn in the page, as PNG bytes: a photo for a product. */
const squarePng = async (page, colour) =>
  Buffer.from(
    await page.evaluate(async (colour) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 400
      const pen = canvas.getContext('2d')
      pen.fillStyle = colour
      pen.fillRect(0, 0, 400, 400)
      pen.fillStyle = '#e8dccb'
      for (let i = 0; i < 400; i += 100) pen.fillRect(i, 0, 3, 400)
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'))
      return [...new Uint8Array(await blob.arrayBuffer())]
    }, colour),
  )

/** What a new-account card says: the login and the password shown once. */
async function madeAccount(page) {
  const card = page.locator('[data-testid=new-account]').last()
  await card.waitFor({ timeout: 15_000 })
  const values = await card.locator('dd').allInnerTexts()
  return { login: values[1].trim(), password: values[2].trim() }
}

/** A shop the administrator opens, and its owner signed in in a window of their own. */
async function newShopOwner(browser, base, admin, name) {
  const desk = await person(browser, { state: admin })
  await desk.page.goto(`${base}/admin`, { waitUntil: 'networkidle' })
  const form = desk.page.locator('form:has(input[name=login]):has(input[name=name])')
  await form.locator('input[name=name]').fill(name)
  await form.locator('input[name=login]').fill(`owner${Date.now() % 10_000_000}`)
  await form.locator('button[type=submit]').click()
  const account = await madeAccount(desk.page)
  await desk.context.close()
  const owner = await person(browser)
  await signIn(owner.page, base, account.login, account.password)
  return owner
}

/** Asks to join at /partners, is let in by the administrator, and signs in to its desk. */
async function joinedPartner(browser, base, admin, kind, name, check) {
  const visitor = await person(browser)
  await visitor.page.goto(`${base}/partners?kind=${kind}`, { waitUntil: 'networkidle' })
  const form = visitor.page.locator('[data-testid=join-form]')
  const fields = form.locator('input:not([type=radio]):not([type=checkbox])')
  await fields.nth(0).fill(name)
  await fields.nth(1).fill('Алматы')
  await fields.nth(2).fill('+7 701 555 00 11')
  if (kind === 'crew') {
    await form.locator('label', { hasText: '橱柜安装' }).click()
    await form.locator('label', { hasText: '贴砖' }).click()
  }
  await form.locator('textarea').fill(kind === 'crew' ? 'Бригада из трёх человек' : 'Керамогранит со склада в Алматы')
  await form.locator('button[type=submit]').click()
  await visitor.page.waitForSelector('[data-testid=join-sent]', { timeout: 15_000 }).catch(() => {})
  check(`the ${kind} asks to join`, (await visitor.page.locator('[data-testid=join-sent]').count()) === 1)
  await visitor.context.close()
  const desk = await person(browser, { state: admin })
  await desk.page.goto(`${base}/admin`, { waitUntil: 'networkidle' })
  const card = desk.page.locator(`[data-partner="${name}"]`)
  await card.locator('input').fill(`${kind}${Date.now() % 10_000_000}`)
  await card.locator('button[type=submit]').click()
  const account = await madeAccount(desk.page)
  check(`the administrator lets the ${kind} in and gets its account`, account.password.length >= 10)
  await desk.context.close()
  const partner = await person(browser)
  await signIn(partner.page, base, account.login, account.password)
  return partner
}

/** The furnished flat from the first page's main button, opened in the editor. Returns its id. */
async function quickProject(page, base) {
  await page.goto(base, { waitUntil: 'networkidle' })
  await page.locator('[data-testid=quick-start]').click()
  await page.waitForURL(/\/project\//, { timeout: 90_000 })
  await page.waitForSelector('[data-testid=quote-chip]', { timeout: 90_000 })
  await sleep(8000)
  return new URL(page.url()).pathname.split('/').pop()
}

/** A customer link for the project, made from the quote panel as a shop does. */
async function proposalLink(page, id) {
  await quotePanel(page, 'customer')
  const make = page.locator('[data-testid=proposal-new]')
  await make.scrollIntoViewIfNeeded()
  await make.click()
  await page.waitForSelector('[data-testid=proposals] article', { timeout: 30_000 }).catch(() => {})
  return page.evaluate(async (id) => (await fetch(`/api/kitchen/proposals/${id}`).then((r) => r.json())).proposals?.[0]?.url ?? null, id)
}

/**
 * A 13 by 13 m house drawn as a designer exports it: every wall two thin lines, doors as gaps with
 * their swing, windows as lines in the gap, dimension lines outside with their lengths, room names
 * (and with `areas` their areas), a worktop and beds, a terrace against the front. `phone` puts it
 * on a screenshot of a phone's PDF viewer: the clock, the file's name, grey margins round the page.
 */
async function drawHouse({ phone, areas }) {
  const PX = 80
  const M = 2.4
  const W = 13
  const canvas = document.createElement('canvas')
  canvas.width = Math.round((W + 2 * M) * PX)
  canvas.height = Math.round((W + 2 * M + 2.6) * PX)
  const c = canvas.getContext('2d')
  c.fillStyle = '#fff'
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.strokeStyle = '#000'
  c.fillStyle = '#000'
  const P = (x, y) => [(x + M) * PX, (y + M) * PX]
  const line = (a, b, width = 1.4) => {
    c.lineWidth = width
    c.beginPath()
    c.moveTo(...P(...a))
    c.lineTo(...P(...b))
    c.stroke()
  }
  const walls = [
    [[0, 0], [W, 0], 0.4, [[1.2, 2.7, 'w'], [5.4, 7, 'w'], [9.8, 11.3, 'w']]],
    [[0, W], [W, W], 0.4, [[1.2, 2.7, 'w'], [5.6, 6.6, 'd'], [9.8, 11.6, 'w']]],
    [[0, 0], [0, W], 0.4, [[1.5, 3, 'w'], [7.5, 9.5, 'w']]],
    [[W, 0], [W, W], 0.4, [[2, 3.5, 'w'], [8.5, 10, 'w']]],
    [[4.3, 0], [4.3, W], 0.2, [[3.6, 4.5, 'd'], [9, 9.9, 'd']]],
    [[8.7, 0], [8.7, W], 0.2, [[2.4, 3.3, 'd'], [10.6, 11.5, 'd']]],
    [[0, 5], [4.3, 5], 0.2, [[1.6, 2.5, 'd']]],
    [[4.3, 8], [8.7, 8], 0.2, [[1.7, 2.6, 'd']]],
    [[8.7, 6.5], [W, 6.5], 0.2, []],
  ]
  for (const [a, b, t, holes] of walls) {
    const flat = a[1] === b[1]
    const length = flat ? b[0] - a[0] : b[1] - a[1]
    const at = (s, k) => (flat ? [a[0] + s, a[1] + k] : [a[0] + k, a[1] + s])
    let from = -t / 2
    const stretches = []
    for (const [h0, h1] of holes) {
      stretches.push([from, h0])
      from = h1
    }
    stretches.push([from, length + t / 2])
    const width = t > 0.3 ? 2.2 : 1.6
    for (const [s0, s1] of stretches) {
      line(at(s0, -t / 2), at(s1, -t / 2), width)
      line(at(s0, t / 2), at(s1, t / 2), width)
      line(at(s0, -t / 2), at(s0, t / 2), width)
      line(at(s1, -t / 2), at(s1, t / 2), width)
    }
    for (const [h0, h1, kind] of holes) {
      if (kind === 'w') for (const k of [-t / 2, 0, t / 2]) line(at(h0, k), at(h1, k), 1)
      else {
        const [x, y] = P(...at(h0, 0))
        c.lineWidth = 1
        c.beginPath()
        c.arc(x, y, (h1 - h0) * PX, 0, Math.PI / 2)
        c.stroke()
      }
    }
  }
  // Dimension lines with their ticks and numbers, outside the walls.
  c.font = `${0.26 * PX}px Helvetica, Arial`
  c.textAlign = 'center'
  for (const [x0, x1, y, text] of [[0, W, -1.6, '13000'], [0, 4.3, -0.8, '4300'], [4.3, 8.7, -0.8, '4400'], [8.7, W, -0.8, '4300']]) {
    line([x0, y], [x1, y], 0.8)
    for (const x of [x0, x1]) {
      line([x - 0.12, y + 0.12], [x + 0.12, y - 0.12], 1)
      line([x, y + 0.15], [x, y + 0.45], 0.6)
    }
    c.fillText(text, ...P((x0 + x1) / 2, y - 0.12))
  }
  // Room names and areas, a worktop, beds, a terrace against the front wall.
  c.font = `${0.3 * PX}px Helvetica, Arial`
  for (const [name, area, x, y] of [['Спальня', '18,8', 2.15, 2.6], ['Гостиная', '30,8', 2.15, 9], ['Кухня', '32,3', 6.5, 4.2], ['Санузел', '19,7', 6.5, 10.5], ['Спальня', '24,8', 10.85, 3.4], ['Детская', '24,8', 10.85, 9.8]]) c.fillText(areas ? `${name} ${area} м²` : name, ...P(x, y))
  const rect = (x0, y0, x1, y1) => {
    for (const [a, b] of [[[x0, y0], [x1, y0]], [[x1, y0], [x1, y1]], [[x1, y1], [x0, y1]], [[x0, y1], [x0, y0]]]) line(a, b, 0.8)
  }
  rect(4.6, 0.5, 8.4, 1.1)
  rect(0.5, 0.5, 2.1, 2.5)
  rect(9.2, 0.5, 10.8, 2.5)
  rect(2.5, W + 0.25, 10.5, W + 2.4)
  c.fillText('Терраса', ...P(6.5, W + 1.3))
  let out = canvas
  if (phone) {
    out = document.createElement('canvas')
    out.width = 1170
    out.height = 2532
    const p = out.getContext('2d')
    p.fillStyle = '#f2f2f7'
    p.fillRect(0, 0, out.width, out.height)
    p.fillStyle = '#000'
    p.font = '44px Helvetica, Arial'
    p.fillText('14:27', 60, 80)
    p.fillRect(1010, 52, 80, 34)
    p.textAlign = 'center'
    p.fillText('дом_13x13_1.pdf', 585, 210)
    p.fillStyle = '#c8c8cd'
    p.fillRect(0, 259, 1170, 2)
    const w = 1090
    const h = Math.round((canvas.height * w) / canvas.width)
    p.fillStyle = '#d7d7dc'
    p.fillRect(37, 597, w + 6, h + 6)
    p.drawImage(canvas, 40, 600, w, h)
    p.fillStyle = '#78787f'
    p.fillText('1 / 1', 120, 2440)
  }
  const blob = await new Promise((done) => out.toBlob(done, 'image/png'))
  return { bytes: [...new Uint8Array(await blob.arrayBuffer())], width: out.width, height: out.height, left: (M - 0.2) * PX, right: (M + W + 0.2) * PX, y: (M + 4) * PX }
    }

export const scenarios = {
  /** From the first page to a priced kitchen, and one change that moves the price. */
  async kitchen({ page, check }, base) {
    await page.goto(base, { waitUntil: 'networkidle' })
    check('the first page offers the kitchen and the home plans', (await page.locator('[data-start]').count()) >= 10)
    await page.locator('[data-task=kitchen]').click()
    await page.waitForSelector('[data-testid=kitchen-preview]')
    await sleep(600)
    const estimate = await page.locator('[data-testid=kitchen-estimate]').innerText()
    check('the wizard shows a price before anything is made', number(estimate) > 100_000, estimate)
    const width = page.locator('dialog input[type=number]').first()
    const usual = await width.inputValue()
    await width.fill('1500')
    await sleep(700)
    check(
      'a room too small says so instead of a price',
      (await page.locator('[data-testid=kitchen-estimate]').count()) === 0,
    )
    await width.fill(usual)
    await sleep(700)
    await page.getByRole('button', { name: '创建' }).click()
    await page.waitForURL(/\/project\//, { timeout: 90_000 })
    await page.waitForSelector('[data-testid=quote-chip]', { timeout: 90_000 })
    await sleep(6000)
    const before = number(await page.locator('[data-testid=quote-chip]').innerText())
    check('the editor shows the price', before > 100_000, before)
    await page.locator('button', { hasText: /^B\d+/ }).filter({ hasText: '地柜' }).last().click()
    await page.waitForSelector('[data-testid=cabinet-card]')
    await page.locator('[data-testid=cabinet-card] select').first().selectOption({ label: '抽屉柜' })
    await page.waitForSelector('[data-testid=quote-change]', { timeout: 10_000 }).catch(() => {})
    const after = number(await page.locator('[data-testid=quote-chip] .font-semibold').innerText())
    check('changing a cabinet changes the price', (await page.locator('[data-testid=quote-change]').count()) === 1)
    check('replacing a cabinet with another kind changes the total in the top bar', after > 0 && after !== before, { before, after })
    await page.keyboard.press('Escape')
    await quotePanel(page)
    const tiers = await page.locator('[data-testid=tiers] button[aria-pressed]').count()
    check('the quote offers three levels of materials', tiers === 3, tiers)
    // Sending to the customer is one click in the top bar away: the link's button, in view.
    await page.locator('[data-testid=top-send]').click()
    await page.waitForSelector('[data-testid=proposal-new]', { state: 'visible', timeout: 10_000 }).catch(() => {})
    check('the top bar takes the shop to the customer link', await page.locator('[data-testid=proposal-new]').isVisible())
    const id = new URL(page.url()).pathname.split('/').pop()
    const scene = await savedScene(page, id)
    const items = Object.values(scene.graph.nodes).filter((node) => node.type === 'item')
    check(
      'the worktop is dressed with a kettle and a board',
      ['cc0-vintage-electric-kettle', 'cc0-wooden-cutting-board'].every((asset) =>
        items.some((item) => item.asset?.id === asset),
      ),
      items.map((item) => item.asset?.id),
    )
  },

  /** A plan drawn in a CAD program: walls, doors, windows and rooms at once, then a design and a price. */
  async cad({ page, check }, base) {
    const id = await newDrawing(page, base)
    // Two rooms, 7 by 4 metres outside, walls 200 thick, in millimetres: a door from outside, one
    // between the rooms, and a window in each room drawn as two lines inside the wall.
    const lines = [
      [0, 0, 1500, 0], [2400, 0, 7000, 0],
      [200, 200, 1500, 200], [2400, 200, 3900, 200], [4100, 200, 6800, 200],
      [0, 4000, 7000, 4000], [200, 3800, 3900, 3800], [4100, 3800, 6800, 3800],
      [1000, 3870, 2500, 3870], [1000, 3930, 2500, 3930], [4800, 3870, 6200, 3870], [4800, 3930, 6200, 3930],
      [0, 0, 0, 4000], [200, 200, 200, 3800], [7000, 0, 7000, 4000], [6800, 200, 6800, 3800],
      [3900, 200, 3900, 1500], [3900, 2400, 3900, 3800], [4100, 200, 4100, 1500], [4100, 2400, 4100, 3800],
    ]
    const dxf = ['0', 'SECTION', '2', 'ENTITIES', ...lines.flatMap(([x1, y1, x2, y2]) => ['0', 'LINE', '8', 'A-WALL', '10', x1, '20', y1, '11', x2, '21', y2]), '0', 'ENDSEC', '0', 'EOF', ''].join('\n')
    await housePanel(page)
    await page.locator('[data-testid=cad-file]').setInputFiles({ name: 'plan.dwg', mimeType: 'application/octet-stream', buffer: Buffer.from('AC1032 not a text drawing') })
    await page.waitForSelector('[data-testid=cad-problem]', { timeout: 10_000 })
    check('a DWG is turned away with what to do about it', (await page.locator('[data-testid=cad-problem]').innerText()).includes('DXF'))
    await page.locator('[data-testid=cad-file]').setInputFiles({ name: 'plan.dxf', mimeType: 'application/dxf', buffer: Buffer.from(dxf) })
    await sleep(6000)
    const nodes = Object.values((await savedScene(page, id)).graph.nodes)
    const count = (type) => nodes.filter((node) => node.type === type).length
    check('the walls of the drawing stand, cut where they meet', count('wall') === 7, count('wall'))
    check('with its two doors and two windows', count('door') === 2 && count('window') === 2, [count('door'), count('window')])
    check('and the two rooms between them are found', count('zone') === 2, count('zone'))
    const thick = nodes.filter((node) => node.type === 'wall').map((wall) => wall.thickness)
    check('the walls are as thick as they were drawn', thick.every((value) => Math.abs(value - 0.2) < 0.005), thick)
    await page.screenshot({ path: join(OUT, 'cad-imported.png') })
    // From the drawing straight to a furnished design with a price.
    await page.locator('[data-testid=auto-design-read]').click()
    await page.waitForSelector('[data-auto-room]', { timeout: 20_000 })
    await page.locator('[data-testid=auto-design-make]').click()
    await page.waitForURL((url) => /\/project\//.test(url.pathname) && !url.pathname.endsWith(id), { timeout: 60_000 })
    await page.waitForSelector('[data-testid=quote-chip]', { timeout: 90_000 })
    await sleep(6000)
    const made = Object.values((await savedScene(page, new URL(page.url()).pathname.split('/').pop())).graph.nodes)
    check('the drawing becomes a furnished design', made.filter((node) => node.type === 'item').length >= 4, made.filter((node) => node.type === 'item').length)
    check('with a price', number(await page.locator('[data-testid=quote-chip]').innerText()) > 0)
    await page.screenshot({ path: join(OUT, 'cad-designed.png') })
  },

  /** A plan somebody drew, empty: every room gets a use and its furniture, in a project of its own. */
  /**
   * A plan that is only a picture: thick outer walls broken at the windows and doors, and a
   * partition drawn as one thin line. Read, scaled by a known length, and built.
   */
  async picture({ page, check }, base) {
    const id = await newDrawing(page, base)
    // 10 mm a dot: 7 by 4 metres outside, walls 200 thick, two windows in the top wall, two doors
    // in the bottom one, and a line three dots thin between the two rooms.
    const png = await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 1000
      canvas.height = 800
      const context = canvas.getContext('2d')
      context.fillStyle = '#fff'
      context.fillRect(0, 0, 1000, 800)
      context.fillStyle = '#111'
      const bars = [
        [150, 200, 250, 220], [410, 200, 600, 220], [740, 200, 850, 220],
        [150, 580, 300, 600], [390, 580, 650, 600], [740, 580, 850, 600],
        [150, 200, 170, 600], [830, 200, 850, 600],
        [500, 220, 503, 580],
      ]
      for (const [x0, y0, x1, y1] of bars) context.fillRect(x0, y0, x1 - x0, y1 - y0)
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'))
      return [...new Uint8Array(await blob.arrayBuffer())]
    })
    await housePanel(page)
    await page.locator('[data-testid=plan-file]').setInputFiles({ name: 'flat.png', mimeType: 'image/png', buffer: Buffer.from(png) })
    await page.waitForSelector('[data-testid=plan-picture]', { timeout: 20_000 })
    // The scale: the two ends of the outer wall, 7 metres apart.
    const box = await page.locator('[data-testid=plan-picture]').boundingBox()
    const at = (x, y) => [box.x + (x / 1000) * box.width, box.y + (y / 800) * box.height]
    await page.mouse.click(...at(150, 640))
    await page.mouse.click(...at(850, 640))
    await page.locator('[data-testid=plan-length]').fill('7000')
    await page.waitForFunction(() => /\d/.test(document.querySelector('[data-testid=plan-found]')?.textContent ?? ''), null, { timeout: 20_000 })
    const found = await page.locator('[data-testid=plan-found]').innerText()
    check('the dialog says what it read: five walls, two doors, two windows', (found.match(/\d+/g) ?? []).join() === '5,2,2', found)
    await page.screenshot({ path: join(OUT, 'picture-read.png') })
    await page.locator('button', { hasText: '生成墙' }).click()
    await sleep(8000)
    const nodes = Object.values((await savedScene(page, id)).graph.nodes)
    const count = (type) => nodes.filter((node) => node.type === type).length
    const walls = nodes.filter((node) => node.type === 'wall')
    check('the walls stand, each wall whole across its windows and doors', walls.length === 5, walls.length)
    check('the thin line is a wall between the two rooms', walls.some((wall) => wall.thickness < 0.15 && Math.abs(Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]) - 3.8) < 0.06), walls.map((wall) => [wall.thickness, Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1])]))
    check('with two doors and two windows where the picture leaves the walls open', count('door') === 2 && count('window') === 2, [count('door'), count('window')])
    check('and the two rooms between them are found', count('zone') === 2, count('zone'))
    const long = walls.map((wall) => Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1])).sort((a, b) => b - a)[0]
    check('at the size the known length gives', Math.abs(long - 6.8) < 0.1, long)
    await page.screenshot({ path: join(OUT, 'picture-built.png') })
    // Undone back to the empty plan, the empty plan is what is kept: the walls do not come back
    // when the page is loaded again (the guard against wiping a scene once stopped this save).
    for (let i = 0; i < 6 && (await page.locator('[data-testid=undo]').getAttribute('aria-disabled')) === 'false'; i++) {
      await page.locator('[data-testid=undo]').click()
      await sleep(500)
    }
    await sleep(3000)
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForSelector('[data-surface=icon-rail]', { timeout: 90_000 })
    await sleep(4000)
    const kept = Object.values((await savedScene(page, id)).graph.nodes)
    check('undone back to the empty plan, it is still empty after a reload', kept.filter((node) => node.type === 'wall').length === 0 && kept.some((node) => node.type === 'level'), kept.map((node) => node.type))
  },

  /**
   * The same flat with its rooms' names and areas printed on it, and the wall between the two
   * rooms not drawn at all. Nobody measures anything: the areas give the size, the two names in
   * one room say a wall is missing, and the rooms are called what the print says. The reading of
   * the print itself is the server's, with a paid model behind it; here its answer is supplied.
   */
  async print({ page, check }, base) {
    const id = await newDrawing(page, base)
    let sent = null
    await page.route('**/api/kitchen/plan-print', async (route) => {
      const request = route.request()
      if (request.method() === 'GET') return route.fulfill({ json: { available: true } })
      sent = { type: request.headers()['content-type'], bytes: request.postDataBuffer()?.length ?? 0 }
      await route.fulfill({
        json: {
          labels: [
            { name: 'Кухня-гостиная', kind: 'kitchenLiving', area: 11.9, x: 0.335, y: 0.5 },
            { name: 'Спальня', kind: 'bedroom', area: 11.8, x: 0.665, y: 0.5 },
          ],
        },
      })
    })
    // 10 mm a dot, as in the picture scenario, without the line between the rooms.
    const png = await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 1000
      canvas.height = 800
      const context = canvas.getContext('2d')
      context.fillStyle = '#fff'
      context.fillRect(0, 0, 1000, 800)
      context.fillStyle = '#111'
      const bars = [
        [150, 200, 250, 220], [410, 200, 600, 220], [740, 200, 850, 220],
        [150, 580, 300, 600], [390, 580, 650, 600], [740, 580, 850, 600],
        [150, 200, 170, 600], [830, 200, 850, 600],
      ]
      for (const [x0, y0, x1, y1] of bars) context.fillRect(x0, y0, x1 - x0, y1 - y0)
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'))
      return [...new Uint8Array(await blob.arrayBuffer())]
    })
    await housePanel(page)
    await page.locator('[data-testid=plan-file]').setInputFiles({ name: 'flat.png', mimeType: 'image/png', buffer: Buffer.from(png) })
    await page.waitForSelector('[data-testid=plan-picture]', { timeout: 20_000 })
    await page.waitForFunction(() => /\d/.test(document.querySelector('[data-testid=plan-found]')?.textContent ?? ''), null, { timeout: 30_000 })
    check('the picture goes to be read as a JPEG the reader takes whole', sent?.type === 'image/jpeg' && sent.bytes > 5000 && sent.bytes < 4 * 1024 * 1024, sent)
    const found = await page.locator('[data-testid=plan-found]').innerText()
    check('with nothing measured the dialog reads four walls, two doors, two windows, and adds a wall', (found.match(/\d+/g) ?? []).join() === '4,2,2,1', found)
    check('the added wall is shown dashed', (await page.locator('[data-testid=plan-added]').count()) === 1)
    await page.screenshot({ path: join(OUT, 'print-read.png') })
    // Sized by the print, the dialog builds the walls itself after a moment; sooner by hand.
    await page.locator('button', { hasText: '生成墙' }).click({ timeout: 3_000 }).catch(() => {})
    await page.waitForSelector('[data-testid=plan-picture]', { state: 'detached', timeout: 15_000 }).catch(() => {})
    await sleep(8000)
    const nodes = Object.values((await savedScene(page, id)).graph.nodes)
    const walls = nodes.filter((node) => node.type === 'wall')
    const length = (wall) => Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1])
    check('five walls stand, the one the print asked for among them', walls.length === 5 && walls.some((wall) => wall.thickness < 0.15), walls.map((wall) => wall.thickness))
    const long = walls.map(length).sort((a, b) => b - a)[0]
    check('at the size the printed areas give, within a twentieth', Math.abs(long / 6.8 - 1) < 0.05, long)
    const rooms = nodes.filter((node) => node.type === 'zone').map((zone) => zone.name).sort()
    check('and the two rooms are called what the print says', rooms.join() === ['卧室', '客餐厨'].sort().join(), rooms)
    await page.screenshot({ path: join(OUT, 'print-built.png') })
  },

  /**
   * The same flat with its rooms' names and areas written on it in Russian, read in the browser by
   * the app's own reader: nothing is intercepted and nothing leaves the page. Nobody measures
   * anything, and the rooms come out named.
   */
  /** "Draw from a floor plan" opens on the floor plan panel, with the simple tools and with all of them. */
  async houseTab({ page, check }, base) {
    const id = await newDrawing(page, base)
    check('a project made to draw from a plan opens on the floor plan panel', new URL(page.url()).searchParams.get('panel') === 'house' && (await page.locator('[data-testid=cad-file]').count()) === 1, page.url())
    await page.evaluate(() => localStorage.setItem('ks-all-tools', '1'))
    try {
      await page.goto(`${base}/project/${id}?panel=house`, { waitUntil: 'networkidle' })
      await page.waitForSelector('[data-testid=cad-file]', { state: 'attached', timeout: 60_000 }).catch(() => {})
      check('with all the tools on, the same link opens the floor plan panel too', (await page.locator('[data-testid=cad-file]').count()) === 1)
      await page.goto(`${base}/project/${id}`, { waitUntil: 'networkidle' })
      await page.waitForSelector('[data-surface=icon-rail]', { timeout: 60_000 }).catch(() => {})
      // Away to the cabinets first, so the floor plan panel has to be opened by its tab.
      await page.locator('[data-surface=icon-rail] button', { hasText: '柜子' }).first().click({ timeout: 20_000 }).catch(() => {})
      await page.waitForFunction(() => !document.querySelector('[data-testid=cad-file]'), null, { timeout: 10_000 }).catch(() => {})
      const away = await page.locator('[data-testid=cad-file]').count()
      await housePanel(page)
      await page.waitForSelector('[data-testid=cad-file]', { state: 'attached', timeout: 20_000 }).catch(() => {})
      check('and the floor plan tab is there to open by hand', away === 0 && (await page.locator('[data-testid=cad-file]').count()) === 1, away)
    } finally {
      await page.evaluate(() => localStorage.removeItem('ks-all-tools'))
    }
  },

  /**
   * A house drawn as a designer exports it: every wall two thin lines, doors as gaps with their
   * swing, windows as lines in the gap, dimension lines outside, a worktop and beds inside, a
   * terrace against the front. Traced, the walls stand joined, with no end left for the editor to
   * mark, and the rooms close.
   */
  async doubleWalls({ page, check }, base) {
    const id = await newDrawing(page, base)
    const png = await page.evaluate(drawHouse, { phone: false, areas: true })
    await housePanel(page)
    await page.locator('[data-testid=plan-file]').setInputFiles({ name: 'house.png', mimeType: 'image/png', buffer: Buffer.from(png.bytes) })
    await page.waitForSelector('[data-testid=plan-picture]', { timeout: 20_000 })
    // The scale: the outer faces of the side walls, 13.4 metres apart.
    const box = await page.locator('[data-testid=plan-picture]').boundingBox()
    const at = (x, y) => [box.x + (x / png.width) * box.width, box.y + (y / png.height) * box.height]
    await page.mouse.click(...at(png.left, png.y))
    await page.mouse.click(...at(png.right, png.y))
    await page.locator('[data-testid=plan-length]').fill('13400')
    await page.waitForFunction(() => /\d/.test(document.querySelector('[data-testid=plan-found]')?.textContent ?? ''), null, { timeout: 30_000 })
    await page.locator('button', { hasText: '生成墙' }).click()
    await sleep(4000)
    const marks = await page.locator('[data-open-wall-end]').count()
    check('the walls stand joined: the editor marks no wall end', marks === 0, marks)
    await page.waitForFunction(async (id) => Object.values((await (await fetch(`/api/scenes/${id}`)).json()).graph.nodes).some((n) => n.type === 'zone'), id, { timeout: 30_000 }).catch(() => {})
    const nodes = Object.values((await savedScene(page, id)).graph.nodes)
    const walls = nodes.filter((node) => node.type === 'wall')
    const rooms = nodes.filter((node) => node.type === 'zone')
    check('each wall once: no face, dimension line or terrace edge stands as a wall of its own', walls.length >= 9 && walls.length <= 14, walls.length)
    check('and the six rooms close', rooms.length >= 6 && rooms.length <= 7, rooms.length)
    await page.screenshot({ path: join(OUT, 'double-walls.png') })
  },

  /**
   * A phone's screenshot of the same house as a PDF, its rooms named but no areas printed, as a
   * house's plan often is: nothing marked, nothing clicked. The bars and margins are cut away, the
   * dimension lines give the size, and the walls go up on their own.
   */
  async screenshot({ page, check }, base) {
    const id = await newDrawing(page, base)
    const png = await page.evaluate(drawHouse, { phone: true, areas: false })
    await housePanel(page)
    await page.locator('[data-testid=plan-file]').setInputFiles({ name: 'дом_13x13_1.png', mimeType: 'image/png', buffer: Buffer.from(png.bytes) })
    await page.waitForSelector('[data-testid=plan-picture]', { timeout: 20_000 })
    const ratio = await page.locator('[data-testid=plan-picture]').evaluate((svg) => svg.viewBox.baseVal.width / svg.viewBox.baseVal.height)
    check('the status bar, the file name and the grey margins are cut away', ratio > 0.75 && ratio < 1.25, ratio)
    // The reader's models are fetched the first time: give it its time.
    await page.waitForSelector('[data-testid=plan-auto]', { timeout: 120_000 }).catch(() => {})
    const status = await page.locator('[data-testid=plan-status]').innerText().catch(() => '')
    check('the size comes from the dimension lines, and nobody is asked for a length', status.includes('比例按图上的尺寸'), status)
    await page.screenshot({ path: join(OUT, 'screenshot-dialog.png') })
    await page.waitForSelector('[data-testid=plan-picture]', { state: 'detached', timeout: 20_000 }).catch(() => {})
    check('the walls go up on their own', (await page.locator('[data-testid=plan-picture]').count()) === 0)
    await page.waitForFunction(async (id) => Object.values((await (await fetch(`/api/scenes/${id}`)).json()).graph.nodes).some((n) => n.type === 'zone'), id, { timeout: 30_000 }).catch(() => {})
    await sleep(2000)
    const nodes = Object.values((await savedScene(page, id)).graph.nodes)
    const walls = nodes.filter((node) => node.type === 'wall')
    const rooms = nodes.filter((node) => node.type === 'zone')
    const long = walls.map((wall) => Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1])).sort((a, b) => b - a)[0] ?? 0
    check('at the size the dimensions give: the house 13 m across, within 3 %', Math.abs(long / 13 - 1) < 0.03, long)
    check('its rooms close, with no wall end for the editor to mark', rooms.length >= 6 && rooms.length <= 7 && (await page.locator('[data-open-wall-end]').count()) === 0, [rooms.length, walls.length])
    await page.screenshot({ path: join(OUT, 'screenshot-built.png') })
  },

  /** Walls that do not all meet: no design and no price are made from them, and it says why. */
  async openWalls({ page, check }, base) {
    await newDrawing(page, base)
    // A room 6 by 4 m drawn in a CAD program, its top wall stopping 35 cm short of the right one.
    const walls = [
      [[0, 0], [5.65, 0]],
      [[0, 4], [6, 4]],
      [[0, 0], [0, 4]],
      [[6, 0], [6, 4]],
      [[3, 0], [3, 4]],
    ]
    const t = 0.2
    const lines = []
    for (const [a, b] of walls) {
      const flat = a[1] === b[1]
      const at = (s, k) => (flat ? [a[0] + s, a[1] + k] : [a[0] + k, a[1] + s])
      const length = flat ? b[0] - a[0] : b[1] - a[1]
      for (const [p, q] of [[at(-t / 2, -t / 2), at(length + t / 2, -t / 2)], [at(-t / 2, t / 2), at(length + t / 2, t / 2)], [at(-t / 2, -t / 2), at(-t / 2, t / 2)], [at(length + t / 2, -t / 2), at(length + t / 2, t / 2)]]) lines.push([...p, ...q])
    }
    const mm = (n) => Math.round(n * 1000)
    const dxf = ['0', 'SECTION', '2', 'ENTITIES', ...lines.flatMap(([x1, y1, x2, y2]) => ['0', 'LINE', '8', 'A-WALL', '10', mm(x1), '20', mm(-y1), '11', mm(x2), '21', mm(-y2)]), '0', 'ENDSEC', '0', 'EOF', ''].join('\n')
    await housePanel(page)
    await page.locator('[data-testid=cad-file]').setInputFiles({ name: 'open.dxf', mimeType: 'application/dxf', buffer: Buffer.from(dxf) })
    await page.waitForSelector('[data-open-wall-end]', { timeout: 20_000 }).catch(() => {})
    check('the editor marks the wall end that is not joined', (await page.locator('[data-open-wall-end]').count()) > 0)
    const note = (await page.locator('[data-open-wall-end]').allInnerTexts()).join(' ')
    check('and says so in the page language, not in English', note.includes('个墙头没接上') && note.includes('显示') && !/wall end|Show/.test(note), note)
    const url = page.url()
    await housePanel(page)
    await page.locator('[data-testid=auto-design-read]').first().click()
    const said = page.locator('[data-testid=auto-design-problem]')
    await said.waitFor({ timeout: 10_000 }).catch(() => {})
    await page.screenshot({ path: join(OUT, 'open-walls.png') })
    check('no design is made from it, and it says why and what to do', (await said.innerText().catch(() => '')).includes('墙还没有接好') && (await page.locator('[data-testid=auto-design-make]').count()) === 0 && page.url() === url, await said.innerText().catch(() => ''))
  },

  /**
   * Walls traced off a picture that close no room: the "户型" panel says so in plain words, looks
   * again when asked, and the case is reported with what the walls were, never the picture.
   */
  async roomless({ page, check }, base) {
    await newDrawing(page, base)
    // Three walls of a 7 by 4 metre room and no fourth: nothing is closed.
    const png = await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 1000
      canvas.height = 800
      const context = canvas.getContext('2d')
      context.fillStyle = '#fff'
      context.fillRect(0, 0, 1000, 800)
      context.fillStyle = '#111'
      for (const [x0, y0, x1, y1] of [[150, 200, 850, 220], [150, 200, 170, 600], [830, 200, 850, 600]]) context.fillRect(x0, y0, x1 - x0, y1 - y0)
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'))
      return [...new Uint8Array(await blob.arrayBuffer())]
    })
    await housePanel(page)
    await page.locator('[data-testid=plan-file]').setInputFiles({ name: 'open.png', mimeType: 'image/png', buffer: Buffer.from(png) })
    await page.waitForSelector('[data-testid=plan-picture]', { timeout: 20_000 })
    const box = await page.locator('[data-testid=plan-picture]').boundingBox()
    const at = (x, y) => [box.x + (x / 1000) * box.width, box.y + (y / 800) * box.height]
    await page.mouse.click(...at(150, 640))
    await page.mouse.click(...at(850, 640))
    await page.locator('[data-testid=plan-length]').fill('7000')
    await page.waitForFunction(() => /\d/.test(document.querySelector('[data-testid=plan-found]')?.textContent ?? ''), null, { timeout: 20_000 })
    await page.locator('button', { hasText: '生成墙' }).click()
    const notice = page.locator('[data-testid=no-rooms]')
    await notice.waitFor({ timeout: 20_000 }).catch(() => {})
    check('walls that close no room: the panel says so plainly, with a way to look again', (await notice.count()) === 1 && (await notice.innerText()).includes('没有找到房间') && (await notice.locator('[data-testid=rooms-retry]').count()) === 1, await notice.innerText().catch(() => ''))
    await page.screenshot({ path: join(OUT, 'roomless.png') })
    await notice.locator('[data-testid=rooms-retry]').click()
    await sleep(1500)
    check('looked for again, still none: it still says so', (await notice.count()) === 1)
    await sleep(1500)
    await page.goto(`${base}/admin`, { waitUntil: 'networkidle' })
    const report = (await page.locator('body').innerText()).match(/No rooms after walls[^\n]*/)?.[0] ?? ''
    check('and the case is reported with what the walls were, not the picture', report.includes('"from":"picture"') && report.includes('"walls":3') && report.includes('"type":"image/png"') && !/data:|base64/.test(report), report)
  },

  async ocr({ page, check }, base) {
    const id = await newDrawing(page, base)
    let asked = 0
    page.on('request', (request) => request.url().includes('/api/kitchen/plan-print') && request.method() === 'POST' && asked++)
    const png = await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 1000
      canvas.height = 800
      const context = canvas.getContext('2d')
      context.fillStyle = '#fff'
      context.fillRect(0, 0, 1000, 800)
      context.fillStyle = '#111'
      const bars = [
        [150, 200, 250, 220], [410, 200, 600, 220], [740, 200, 850, 220],
        [150, 580, 300, 600], [390, 580, 650, 600], [740, 580, 850, 600],
        [150, 200, 170, 600], [830, 200, 850, 600],
      ]
      for (const [x0, y0, x1, y1] of bars) context.fillRect(x0, y0, x1 - x0, y1 - y0)
      // As a developer prints them: the name, and the area under it.
      context.font = '600 26px Arial, Helvetica, sans-serif'
      context.textAlign = 'center'
      for (const [name, area, x] of [['Кухня', '11,9', 335], ['Спальня', '11,8', 665]]) {
        context.fillText(name, x, 385)
        context.fillText(area, x, 422)
      }
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'))
      return [...new Uint8Array(await blob.arrayBuffer())]
    })
    await housePanel(page)
    await page.locator('[data-testid=plan-file]').setInputFiles({ name: 'flat.png', mimeType: 'image/png', buffer: Buffer.from(png) })
    await page.waitForSelector('[data-testid=plan-picture]', { timeout: 20_000 })
    // The models are fetched from the app the first time: give the reading its time.
    await page.waitForFunction(() => /\d/.test(document.querySelector('[data-testid=plan-found]')?.textContent ?? '') && !/正在读/.test(document.querySelector('[data-testid=plan-status]')?.textContent ?? ''), null, { timeout: 90_000 })
    const status = await page.locator('[data-testid=plan-status]').innerText()
    check('the dialog read the two rooms off the picture itself and sized the plan by them', status.includes('2 个房间'), status)
    const found = await page.locator('[data-testid=plan-found]').innerText()
    check('with nothing measured it reads four walls, two doors, two windows, and adds a wall', (found.match(/\d+/g) ?? []).join() === '4,2,2,1', found)
    await page.screenshot({ path: join(OUT, 'ocr-read.png') })
    // Sized by the print, the dialog builds the walls itself after a moment; sooner by hand.
    await page.locator('button', { hasText: '生成墙' }).click({ timeout: 3_000 }).catch(() => {})
    await page.waitForSelector('[data-testid=plan-picture]', { state: 'detached', timeout: 15_000 }).catch(() => {})
    await sleep(8000)
    const nodes = Object.values((await savedScene(page, id)).graph.nodes)
    const walls = nodes.filter((node) => node.type === 'wall')
    const long = walls.map((wall) => Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1])).sort((a, b) => b - a)[0]
    check('five walls stand, at the size the printed areas give, within a tenth', walls.length === 5 && Math.abs(long / 6.8 - 1) < 0.1, [walls.length, long])
    const rooms = nodes.filter((node) => node.type === 'zone').map((zone) => zone.name).sort()
    check('and the rooms are called what the print says', rooms.join() === ['卧室', '厨房'].sort().join(), rooms)
    check('the picture was never sent to be read', asked === 0, asked)
    await page.screenshot({ path: join(OUT, 'ocr-built.png') })
  },

  async auto({ page, check }, base) {
    const source = await newHome(page, base)
    // The same flat as it would have been drawn: walls, doors, windows and unnamed rooms.
    const drawn = await page.evaluate(async (id) => {
      const scene = await fetch(`/api/scenes/${id}`, { cache: 'no-store' }).then((r) => r.json())
      const nodes = scene.graph.nodes
      const gone = new Set()
      const drop = (key) => {
        gone.add(key)
        for (const child of nodes[key]?.children ?? []) drop(child)
      }
      for (const node of Object.values(nodes)) if (node.type === 'item' || node.type === 'cabinet') drop(node.id)
      const kept = Object.fromEntries(
        Object.entries(nodes)
          .filter(([key]) => !gone.has(key))
          .map(([key, node]) => [
            key,
            {
              ...node,
              ...(Array.isArray(node.children) ? { children: node.children.filter((child) => !gone.has(child)) } : {}),
              ...(node.type === 'zone' ? { name: '' } : {}),
            },
          ]),
      )
      const made = await fetch('/api/scenes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Drawn plan', graph: { ...scene.graph, nodes: kept } }),
      }).then((r) => r.json())
      return made.id
    }, source)
    await page.goto(`${base}/project/${drawn}`, { waitUntil: 'networkidle' })
    await page.waitForSelector('[data-surface=icon-rail]', { timeout: 90_000 })
    await sleep(5000)
    await page.locator('[data-surface=icon-rail] button', { hasText: '户型' }).click()
    await page.locator('[data-testid=auto-design-read]').click()
    await page.waitForSelector('[data-auto-room]', { timeout: 20_000 })
    const uses = await page.locator('[data-auto-room]').evaluateAll((all) => all.map((one) => one.value))
    check('every room of the plan is given a use', uses.length >= 4 && uses.every(Boolean), uses)
    check('one of them to cook in', uses.some((use) => use.startsWith('kitchen')), uses)
    await page.locator('[data-testid=auto-design-make]').click()
    await page.waitForURL((url) => /\/project\//.test(url.pathname) && !url.pathname.endsWith(drawn), { timeout: 60_000 })
    await page.waitForSelector('[data-testid=quote-chip]', { timeout: 90_000 })
    const made = new URL(page.url()).pathname.split('/').pop()
    const nodes = Object.values((await savedScene(page, made)).graph.nodes)
    const count = (type) => nodes.filter((node) => node.type === type).length
    check('the new project has cabinets and furniture in it', count('cabinet') >= 2 && count('item') >= 10, [count('cabinet'), count('item')])
    check('its rooms are named', nodes.filter((node) => node.type === 'zone').every((zone) => zone.name), nodes.filter((node) => node.type === 'zone').map((zone) => zone.name))
    const total = number(await page.locator('[data-testid=quote-chip]').innerText())
    check('and it has a price', total > 100000, total)
    const before = Object.values((await savedScene(page, drawn)).graph.nodes)
    check('what was drawn is left as it was', !before.some((node) => node.type === 'item' || node.type === 'cabinet'))
  },

  /** A look for the whole home: one click, every cabinet, floor and wall, and one step back. */
  async style({ page, check }, base) {
    const id = await newHome(page, base)
    await page.locator('[data-surface=icon-rail] button', { hasText: '户型' }).click()
    await page.waitForSelector('[data-testid=style-picker]', { timeout: 15_000 })
    const view = await page.locator('canvas').first().boundingBox()
    const clip = { x: view.x + view.width * 0.25, y: view.y + view.height * 0.2, width: view.width * 0.5, height: view.height * 0.5 }
    await sleep(1500)
    const before = (await page.screenshot({ clip })).toString('base64')
    const still = (await page.screenshot({ clip })).toString('base64')
    await page.locator('[data-testid=style-picker] [data-style=dark]').click()
    await sleep(5000)
    await page.screenshot({ path: join(OUT, 'style-dark.png') })
    const after = (await page.screenshot({ clip })).toString('base64')
    if (before === still) check('the home looks different in the dark look', after !== before)
    const nodes = Object.values((await savedScene(page, id)).graph.nodes)
    const zones = nodes.filter((node) => node.type === 'zone')
    check('every room that is not tiled gets the wall colour', zones.filter((zone) => zone.wallMaterial === 'library:preset-greige').length === zones.length - 1, zones.map((zone) => zone.wallMaterial))
    check('the bathroom stays tiled, in the dark tile', zones.filter((zone) => zone.floor?.finish === 'library:flooring-darkceramic22').length === 1, zones.map((zone) => zone.floor?.finish))
    const fronts = nodes.filter((node) => node.type === 'cabinet-module').map((node) => node.slots?.front)
    check('every cabinet front is charcoal or grey', fronts.length > 5 && fronts.every((front) => front === 'library:preset-charcoal' || front === 'library:preset-midgrey'), [...new Set(fronts)])
    await page.locator('[data-testid=style-picker] [data-style=warm]').click()
    await sleep(4000)
    await page.screenshot({ path: join(OUT, 'style-warm.png') })
    // Saved a moment after the click: asked for until it is there, not at a guessed time.
    let warm = []
    for (let i = 0; i < 12; i++) {
      warm = Object.values((await savedScene(page, id)).graph.nodes).filter((node) => node.type === 'cabinet-module').map((node) => node.slots?.front)
      if (warm.includes('library:wood-woodfine1')) break
      await sleep(1500)
    }
    check('another click, another look', warm.includes('library:wood-woodfine1') && !warm.includes('library:preset-charcoal'), [...new Set(warm)])
    // The top bar's undo takes the last look back, as the keyboard does.
    check('undo is offered in the top bar', (await page.locator('[data-testid=undo]').getAttribute('aria-disabled')) === 'false')
    await page.locator('[data-testid=undo]').click()
    let back = []
    for (let i = 0; i < 12; i++) {
      back = Object.values((await savedScene(page, id)).graph.nodes).filter((node) => node.type === 'cabinet-module').map((node) => node.slots?.front)
      if (!back.includes('library:wood-woodfine1')) break
      await sleep(1500)
    }
    check('and one press of it brings the dark look back', back.length > 5 && back.every((front) => front === 'library:preset-charcoal' || front === 'library:preset-midgrey'), [...new Set(back)])
    check('the look it undid is no longer lit', (await page.locator('[data-testid=style-picker] [data-style=warm]').getAttribute('aria-pressed')) === 'false')
  },

  /** A customer's budget: held against the price, and what it buys found from the price list. */
  async budget({ page, check }, base) {
    const id = await newKitchen(page, base)
    await quotePanel(page)
    const total = number(await page.locator('[data-testid=quote-total]').innerText())
    const state = () => page.locator('[data-testid=budget-state]').getAttribute('data-over')
    const budget = Math.round(total * 1.3)
    await page.locator('[data-testid=budget-input]').fill(String(budget))
    await sleep(800)
    check('a budget above the price is within', (await state()) === 'false')
    await page.locator('[data-testid=budget-fit]').click()
    await page.waitForSelector('[data-testid=budget-result]', { timeout: 20_000 })
    const offered = number(await page.locator('[data-testid=budget-total]').innerText())
    check('better materials are offered for the money', offered > total && offered <= budget, [total, offered, budget])
    await page.locator('[data-testid=budget-apply]').click()
    await sleep(2500)
    const after = number(await page.locator('[data-testid=quote-total]').innerText())
    check('taking the offer brings the price to what was said', after === offered, [after, offered])
    check('and it is still within the budget', (await state()) === 'false')
    const saved = await page.evaluate(
      (id) => fetch(`/api/kitchen/options/${id}`, { cache: 'no-store' }).then((r) => r.json()),
      id,
    )
    check('the budget is kept with the project', JSON.stringify(saved).includes(`"budget":${budget}`), saved)
    await page.locator('[data-testid=budget-input]').fill(String(Math.round(total * 0.5)))
    await sleep(800)
    check('a budget below the price says how much over', (await state()) === 'true')
    await page.locator('[data-testid=budget-fit]').click()
    await page.waitForSelector('[data-testid=budget-result]', { timeout: 20_000 })
    const fits = await page.locator('[data-testid=budget-result]').getAttribute('data-fits')
    check('and that nothing in the price list reaches it', fits === 'false', fits)
  },

  /** The builders' drawings of a flat: the three sheets, their settings and the CAD file. */
  async drawings({ page, context, check }, base) {
    const id = await newHome(page, base)
    const sheet = await context.newPage()
    await sheet.goto(`${base}/drawings/${id}`, { waitUntil: 'networkidle' })
    await sheet.waitForSelector('.kd-page', { timeout: 30_000 })
    const titles = await sheet.locator('.kd-page .kd-stamp').allInnerTexts()
    check('plan, sizes, ceiling, sockets, wiring, water, tiles, then an elevation for every room', titles.length === 11, titles.length)
    for (const title of ['平面尺寸图', '吊顶布置图', '开关插座布置图', '电路回路图', '水路图', '排砖图'])
      check(`there is a sheet "${title}"`, titles.some((text) => text.includes(title)))
    const legend = await sheet.locator('.kd-legend ul').first().innerText()
    check('the legend counts sockets and switches', /插座/.test(legend) && /开关/.test(legend) && number(legend) > 0, legend)
    const lights = () => sheet.locator('.kd-page').nth(2).locator('circle').count()
    const before = await lights()
    await sheet.locator('label.kd-setting', { hasText: '灯距' }).locator('input').fill('900')
    await sleep(800)
    check('lights set closer together are more of them', (await lights()) > before, [before, await lights()])
    // The circuits behind the sockets and lights: a panel, a line to a circuit, and its schedule.
    const circuits = await sheet.locator('[data-circuit]').count()
    const schedule = await sheet.locator('[data-testid=wiring-legend] li').allInnerTexts()
    check('the wiring is drawn from a panel, circuit by circuit', (await sheet.locator('[data-testid=wiring-panel]').count()) === 1 && circuits >= 6, circuits)
    check('every circuit is in the schedule with its breaker and cable', schedule.length === circuits && schedule.every((line) => / A/.test(line) && /mm²/.test(line)), schedule.slice(0, 2))
    check('lights and sockets are on circuits of their own', schedule.some((line) => line.includes('照明') && line.includes('10 A')) && schedule.some((line) => line.includes('插座') && line.includes('16 A')))
    await sheet.locator('.kd-page', { has: sheet.locator('[data-testid=wiring-plan]') }).screenshot({ path: join(OUT, 'wiring-sheet.png') })
    // The tiled floors, piece by piece: how many to buy, and more of them when laid at an angle.
    const toBuy = async () =>
      (await sheet.locator('[data-testid=tile-legend] li').allInnerTexts())
        .map((line) => Number(line.match(/需购 (\d+) 块/)?.[1] ?? 0))
        .reduce((sum, n) => sum + n, 0)
    const pieces = () => sheet.locator('[data-tile-room] polygon').count()
    const straight = await toBuy()
    check('every tiled floor is drawn tile by tile and counted', straight > 10 && (await pieces()) >= straight, [straight, await pieces()])
    await sheet.locator('[data-testid=tile-pattern]').selectOption('diagonal')
    await sleep(800)
    check('laid at an angle the floors take more tiles', (await toBuy()) > straight, [straight, await toBuy()])
    const [download] = await Promise.all([
      sheet.waitForEvent('download'),
      sheet.getByRole('button', { name: 'DXF 施工图' }).click(),
    ])
    const dxf = readFileSync(await download.path(), 'utf8')
    const layers = new Set(dxf.split(/\r?\n/).filter((_, i, all) => i > 0 && all[i - 1].trim() === '8'))
    for (const layer of ['WALL', 'ROOM', 'LIGHT', 'ELECTRIC', 'TILE', 'PANEL', 'WIRING'])
      check(`the CAD file has the layer ${layer}`, layers.has(layer), [...layers])
    check('the CAD file is closed properly', dxf.trimEnd().endsWith('EOF'))
    await sleep(1500)
    await sheet.reload({ waitUntil: 'networkidle' })
    await sheet.waitForSelector('.kd-page')
    const kept = await sheet.locator('label.kd-setting', { hasText: '灯距' }).locator('input').inputValue()
    check('the spacing is kept with the project', kept === '900', kept)
    const pattern = await sheet.locator('[data-testid=tile-pattern]').inputValue()
    check('and so is the way the tiles are laid', pattern === 'diagonal', pattern)
    await sheet.close()
  },

  /** Builders' work in the quote: counted off the plan, the same on the panel and on paper. */
  async works({ page, context, check }, base) {
    await newHome(page, base)
    await quotePanel(page, 'price')
    const before = number(await page.locator('[data-testid=quote-total]').innerText())
    await page.locator('label', { hasText: '含装修施工' }).click()
    await sleep(1500)
    const after = number(await page.locator('[data-testid=quote-total]').innerText())
    check('builders work adds to the total', after > before, [before, after])
    const lines = await page.locator('[data-fold=price] li').allInnerTexts()
    for (const work of ['铺木地板', '铺地砖', '批灰刷漆', '吊顶', '电路点位', '电线 3×2.5', '断路器', '配电箱', '冷水管', '排水点', '室内门安装'])
      check(`the quote lists "${work}"`, lines.some((line) => line.includes(work)))
    await sleep(1500)
    const [sheet] = await Promise.all([
      context.waitForEvent('page'),
      page.getByRole('button', { name: '客户报价单', exact: true }).click(),
    ])
    await sheet.waitForSelector('[data-testid=sheet-total]', { timeout: 30_000 })
    const printed = number(await sheet.locator('[data-testid=sheet-total]').innerText())
    check('the printed quote comes to the same', printed === after, [printed, after])
    await sheet.close()
    await page.locator('label', { hasText: '含装修施工' }).click()
    await sleep(1500)
    const off = number(await page.locator('[data-testid=quote-total]').innerText())
    check('and taking it out again takes it off', off === before, [off, before])
  },

  /** Ceilings: a finish laid by clicking the room, a stepped edge with a lit cove, the price and the drawing. */
  async ceilings({ page, context, check }, base) {
    const id = await newHome(page, base)
    await housePanel(page)
    await page.waitForSelector('[data-testid=surface-picker]', { timeout: 15_000 })
    await page.locator('[data-surface-tab=ceiling]').click()
    await page.waitForSelector('[data-testid=ceiling-tab]')
    const finishes = await page.locator('[data-ceiling-finish]').count()
    check('paint, stretch film, board and wood to choose from', finishes >= 12, finishes)
    const rooms = await page.locator('[data-ceiling-room]').count()
    check('every room is listed with its ceiling', rooms >= 4, rooms)
    const ceilings = async () =>
      Object.values((await savedScene(page, id)).graph.nodes).filter((node) => node.type === 'ceiling')
    check('the rooms have their ceilings', (await ceilings()).length >= rooms, (await ceilings()).length)
    // All rooms at once, then one room by a click in the picture.
    await page.locator('[data-ceiling-finish="ks-stretch-gloss"]').click()
    await page.locator('[data-testid=ceiling-all]').click()
    await sleep(4500)
    const glossy = (await ceilings()).filter((c) => c.slots?.surface === 'library:ks-stretch-gloss').length
    check('laid in every room', glossy === (await ceilings()).length, glossy)
    await page.locator('[data-ceiling-finish="wood-finewood27"]').click()
    const box = await page.locator('canvas').first().boundingBox()
    const at = [box.x + box.width * 0.38, box.y + box.height * 0.305]
    await page.mouse.move(...at)
    await sleep(500)
    await page.mouse.click(...at)
    await sleep(4500)
    const said = await page.locator('[data-testid=ceiling-said]').innerText()
    const wood = (await ceilings()).filter((c) => c.slots?.surface === 'library:wood-finewood27').length
    check('the room clicked has its ceiling in wood, the others not', wood >= 1 && wood < (await ceilings()).length, [wood, said])
    // A stepped edge: made, widened, priced, drawn, and taken away.
    const first = page.locator('[data-ceiling-room]').first()
    const name = await first.getAttribute('data-ceiling-room')
    await first.locator('[data-ceiling-cove]').check()
    await sleep(4500)
    const parts = async () =>
      Object.values((await savedScene(page, id)).graph.nodes).filter((node) => node.metadata?.ksCove)
    const made = await parts()
    check('the band, its ledge and the LED strip hang on every side', made.length >= 12 && made.some((p) => p.metadata.ksCove.part === 'strip'), made.length)
    await first.locator('[data-testid=cove-width]').fill('500')
    await first.locator('[data-testid=cove-width]').press('Enter')
    await sleep(4500)
    const wider = await parts()
    check('made wider, it is made again that wide', wider.length === made.length && wider.every((p) => p.metadata.ksCove.width === 0.5), wider.map((p) => p.metadata.ksCove.width).slice(0, 3))
    await first.locator('[data-ceiling-look]').click()
    await sleep(2500)
    await page.screenshot({ path: join(OUT, 'ceiling-look-up.png') })
    check('the ceiling can be looked at from below', (await page.locator('[data-testid=ceiling-above]').count()) === 1)
    await page.locator('[data-testid=ceiling-above]').click()
    await quotePanel(page, 'price')
    await page.locator('label', { hasText: '含装修施工' }).click()
    await sleep(2000)
    const lines = await page.locator('[data-fold=price] li').allInnerTexts()
    for (const work of ['拉伸吊顶', '吊顶：木饰面', '周边吊边', '灯槽灯带'])
      check(`the quote lists "${work}"`, lines.some((line) => line.includes(work)), lines.filter((line) => line.includes('吊')))
    const sheet = await context.newPage()
    await sheet.goto(`${base}/drawings/${id}`, { waitUntil: 'networkidle' })
    await sheet.waitForSelector('.kd-page', { timeout: 30_000 })
    const ceilingSheet = sheet.locator('.kd-page', { hasText: '吊顶布置图' })
    const band = await ceilingSheet.locator('[data-band="500"]').count()
    const text = await ceilingSheet.innerText()
    check(`the ceiling plan draws the band of ${name} and says its heights`, band === 1 && text.includes('带灯槽'), [band, text.match(/跌级[^\n]*/)?.[0]])
    await ceilingSheet.screenshot({ path: join(OUT, 'ceiling-sheet.png') })
    await sheet.close()
    await housePanel(page)
    await page.waitForSelector('[data-testid=surface-picker]', { timeout: 15_000 })
    await page.locator('[data-surface-tab=ceiling]').click()
    await page.locator('[data-ceiling-room]').first().locator('[data-ceiling-cove]').uncheck()
    await sleep(4500)
    check('taken away, nothing of it is left', (await parts()).length === 0)
  },

  /** Floors and walls: the app's own finishes, and what the shop uploads for itself. */
  async finishes({ page, check }, base) {
    const id = await newHome(page, base)
    await page.locator('[data-surface=icon-rail] button', { hasText: '户型' }).click()
    await page.waitForSelector('[data-testid=surface-picker]', { timeout: 15_000 })
    const tabs = await page.locator('[data-surface-tab]').allInnerTexts()
    check('floor, walls and the shop own finishes', ['地面', '墙面', '我的'].every((tab) => tabs.includes(tab)), tabs)
    const broken = await page.locator('[data-built-in] img').evaluateAll(async (images) => {
      await Promise.all(
        images.map((image) =>
          image.complete ? null : new Promise((done) => ((image.onload = done), (image.onerror = done))),
        ),
      )
      return images.filter((image) => image.naturalWidth === 0).length
    })
    check('every finish has its picture', broken === 0, broken)
    await page.locator('[data-built-in="flooring-tile86"]').click()
    const box = await page.locator('canvas').first().boundingBox()
    const at = [box.x + box.width * 0.38, box.y + box.height * 0.305]
    await page.mouse.move(...at)
    await sleep(500)
    await page.mouse.click(...at)
    await sleep(1200)
    await page.getByRole('button', { name: '铺好了' }).click()
    await sleep(4500)
    const floors = Object.values((await savedScene(page, id)).graph.nodes)
      .filter((node) => node.type === 'zone')
      .map((node) => node.floor?.finish)
    check('the floor clicked is laid with the tile', floors.includes('library:flooring-tile86'), floors)

    await page.locator('[data-surface-tab=mine]').click()
    await page.waitForSelector('[data-testid=own-assets]')
    const png = await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 400
      const context = canvas.getContext('2d')
      context.fillStyle = '#7c2f2a'
      context.fillRect(0, 0, 400, 400)
      context.fillStyle = '#d98f6a'
      context.fillRect(10, 10, 180, 180)
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'))
      return [...new Uint8Array(await blob.arrayBuffer())]
    })
    const name = `回归砖-${Date.now() % 100000}`
    await page.locator('[data-testid=own-file]').setInputFiles({ name: `${name}.png`, mimeType: 'image/png', buffer: Buffer.from(png) })
    await page.waitForSelector('[data-testid=own-form]')
    await page.locator('[data-testid=own-price]').fill('9000')
    await page.locator('[data-testid=own-form]').getByRole('button', { name: '保存' }).click()
    await page.waitForSelector(`[data-own-surface="${name}"]`, { timeout: 20_000 })
    const own = await page.evaluate(() => fetch('/api/kitchen/assets').then((response) => response.json()))
    const mine = own.products.find((product) => product.name === name)
    check('an uploaded picture becomes a finish of the shop own', !!mine?.photoUrl && mine.own === true, mine)
    check('with the price it was given', mine?.price === 9000, mine?.price)

    // Laid on the same floor, the tile is bought for it: in the quote once the builders' work is.
    await page.locator(`[data-own-surface="${name}"]`).click()
    await page.mouse.move(...at)
    await sleep(500)
    await page.mouse.click(...at)
    await sleep(1200)
    await page.getByRole('button', { name: '铺好了' }).click()
    await sleep(4500)
    const laid = Object.values((await savedScene(page, id)).graph.nodes)
      .filter((node) => node.type === 'zone')
      .map((node) => node.floor?.finish)
    check('the floor is laid with the shop own tile', laid.includes(`library:market-${mine?.id}`), laid)
    await quotePanel(page, 'price')
    const bare = number(await page.locator('[data-testid=quote-total]').innerText())
    await page.locator('label', { hasText: '含装修施工' }).click()
    await sleep(1500)
    const lines = await page.locator('[data-fold=price] li').allInnerTexts()
    const bought = lines.find((line) => line.includes('地面材料') && line.includes(name))
    check('the quote buys the tile for that floor', !!bought, lines.filter((line) => line.includes('材料')))
    const priced = number(await page.locator('[data-testid=quote-total]').innerText())
    check('and it adds to the total', priced > bare, [bare, priced])
    await page.locator('label', { hasText: '含装修施工' }).click()
    await sleep(1500)
    if ((await page.locator('[data-testid=surface-picker]').count()) === 0)
      await page.locator('[data-surface=icon-rail] button', { hasText: '户型' }).click()
    await page.waitForSelector('[data-testid=surface-picker]', { timeout: 15_000 })
    // The same tile in a bond and turned: the editor lays it so, and the choice is kept.
    const pictures = page.locator('[data-testid=tile-pictures]')
    check('a tile is laid straight until told otherwise', (await pictures.getAttribute('data-pattern')) === 'straight')
    mkdirSync(OUT, { recursive: true })
    // What the floor looks like, taken from the middle of the picture: the same twice when nothing
    // changes, so a difference is the pattern and not the drawing settling.
    const view = await page.locator('canvas').first().boundingBox()
    const clip = {
      x: view.x + view.width * 0.3,
      y: view.y + view.height * 0.25,
      width: view.width * 0.3,
      height: view.height * 0.3,
    }
    const floor = async (name) => {
      await sleep(2500)
      await page.screenshot({ path: join(OUT, `pattern-${name}.png`) })
      return (await page.screenshot({ clip })).toString('base64')
    }
    const straight = await floor('straight')
    const still = (await page.screenshot({ clip })).toString('base64')
    await page.locator('[data-testid=lay-pattern]').selectOption('brick')
    await page.waitForSelector('[data-testid=tile-pictures][data-pattern=brick][data-pictures="1"]', { timeout: 20_000, state: 'attached' })
    const brick = await floor('brick')
    await page.locator('[data-testid=lay-pattern]').selectOption('diagonal')
    const diagonal = await floor('diagonal')
    if (straight === still) {
      check('a brick bond changes how the laid floor is drawn', brick !== straight)
      check('and a diagonal lay changes it again', diagonal !== brick && diagonal !== straight)
    } else check('the picture holds still enough to compare patterns', false, 'the floor changed with nothing done')
    const kept = await page.evaluate(
      (id) => fetch(`/api/kitchen/options/${id}`, { cache: 'no-store' }).then((r) => r.json()),
      id,
    )
    check('the pattern is kept with the project', kept.site?.tile?.pattern === 'diagonal', kept.site?.tile)
    if ((await page.locator('[data-testid=own-assets]').count()) === 0)
      await page.locator('[data-surface-tab=mine]').click()
    await page.waitForSelector('[data-testid=own-assets]', { timeout: 15_000 })
    page.once('dialog', (dialog) => dialog.accept())
    await page.locator(`[data-own-surface="${name}"]`).locator('xpath=..').locator('button[aria-label^="删除"]').click()
    await sleep(1500)
    const left = await page.evaluate(() => fetch('/api/kitchen/assets').then((response) => response.json()))
    check('and can be removed again', !left.products.some((product) => product.name === name))
  },

  /** A model from another program: read, measured, stood up, resized and kept as the shop's own. */
  async models({ page, check }, base) {
    await newHome(page, base)
    await page.locator('[data-surface=icon-rail] button', { hasText: '户型' }).click()
    await page.waitForSelector('[data-testid=surface-picker]', { timeout: 15_000 })
    await page.locator('[data-surface-tab=mine]').click()
    await page.waitForSelector('[data-testid=own-assets]')
    // A table drawn in millimetres: a top 1200 by 600 at 750 high on four legs, in an oak brown.
    const boxes = [[0, 710, 0, 1200, 750, 600], ...[[0, 0], [1150, 0], [0, 550], [1150, 550]].map(([x, z]) => [x, 0, z, x + 50, 710, z + 50])]
    const obj = ['mtllib table.mtl', 'usemtl oak']
    boxes.forEach(([x0, y0, z0, x1, y1, z1], n) => {
      for (const [x, y, z] of [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]) obj.push(`v ${x} ${y} ${z}`)
      const o = n * 8
      for (const face of [[1, 2, 3, 4], [5, 8, 7, 6], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 8, 4], [4, 8, 5, 1]]) obj.push(`f ${face.map((i) => i + o).join(' ')}`)
    })
    const name = `回归桌-${Date.now() % 100000}`
    const files = [
      { name: `${name}.obj`, mimeType: 'text/plain', buffer: Buffer.from(obj.join('\n')) },
      { name: 'table.mtl', mimeType: 'text/plain', buffer: Buffer.from('newmtl oak\nKd 0.55 0.33 0.16\n') },
    ]
    const sizes = () => page.locator('[data-testid=own-form] input[type=number]').evaluateAll((all) => all.slice(0, 3).map((one) => Number(one.value)))
    await page.locator('[data-testid=own-file]').setInputFiles([{ name: 'chair.skp', mimeType: 'application/octet-stream', buffer: Buffer.from('skp') }])
    await sleep(800)
    check('a file only its own program opens says what to export instead', (await page.locator('[data-testid=own-assets] [role=alert]').innerText()).includes('FBX'))
    await page.locator('[data-testid=own-file]').setInputFiles(files)
    await page.waitForSelector('[data-testid=own-form]', { timeout: 30_000 })
    check('an OBJ in millimetres is read at its real size', JSON.stringify(await sizes()) === '[1200,750,600]', await sizes())
    check('with a picture of it', (await page.locator('[data-testid=own-preview]').count()) === 1)
    await page.screenshot({ path: join(OUT, 'model-read.png') })
    await page.locator('[data-testid=own-turn]').click()
    await sleep(2500)
    check('a turn lays it on its side: height and depth change places', JSON.stringify(await sizes()) === '[1200,600,750]', await sizes())
    for (let i = 0; i < 3; i++) {
      await page.locator('[data-testid=own-turn]').click()
      await sleep(2500)
    }
    check('four turns bring it back', JSON.stringify(await sizes()) === '[1200,750,600]', await sizes())
    await page.locator('[data-testid=own-form] input[type=number]').first().fill('1400')
    await page.locator('[data-testid=own-form]').getByRole('button', { name: '保存' }).click()
    await page.waitForSelector(`[data-own-model="${name}"]`, { timeout: 30_000 })
    const kept = await page.evaluate(async (name) => {
      const own = await fetch('/api/kitchen/assets').then((r) => r.json())
      const mine = own.products.find((product) => product.name === name)
      const bytes = new Uint8Array(await fetch(mine.modelUrl).then((r) => r.arrayBuffer()))
      const view = new DataView(bytes.buffer)
      const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true))))
      return {
        magic: new TextDecoder().decode(bytes.subarray(0, 4)),
        size: [mine.width, mine.height, mine.depth],
        // How much each node stretches its contents: written as a matrix, or as a scale of its own.
        scales: json.nodes.map((node) => node.scale ?? (node.matrix ? [node.matrix[0], node.matrix[5], node.matrix[10]] : null)).filter(Boolean),
        colours: json.materials.map((material) => material.pbrMetallicRoughness?.baseColorFactor),
      }
    }, name)
    check('it is kept as a GLB at the width that was typed', kept.magic === 'glTF' && JSON.stringify(kept.size) === '[1400,750,600]', kept)
    const near = (a, b) => Math.abs(a - b) < 0.002
    check('stretched to that width and brought to metres', kept.scales.some((s) => near(s[0], 1400 / 1200) && near(s[1], 1)) && kept.scales.some((s) => near(Math.abs(s[0]), 0.001)), kept.scales)
    check('in the colour its material names', kept.colours.some((c) => c && c[0] > c[1] && c[1] > c[2]), kept.colours)
    // The plainest kind there is: an STL has no colour and no unit.
    const stl = ['solid t', ...[[[0, 0, 0], [400, 0, 0], [0, 400, 0]], [[0, 0, 0], [0, 400, 0], [0, 0, 400]], [[0, 0, 0], [0, 0, 400], [400, 0, 0]], [[400, 0, 0], [0, 0, 400], [0, 400, 0]]].map((face) => `facet normal 0 0 0\nouter loop\n${face.map((p) => `vertex ${p.join(' ')}`).join('\n')}\nendloop\nendfacet`), 'endsolid t'].join('\n')
    await page.locator('[data-testid=own-file]').setInputFiles([{ name: 'wedge.stl', mimeType: 'model/stl', buffer: Buffer.from(stl) }])
    await page.waitForSelector('[data-testid=own-form]', { timeout: 30_000 })
    check('an STL is read too', JSON.stringify(await sizes()) === '[400,400,400]', await sizes())
    await page.locator('[data-testid=own-form]').getByRole('button', { name: '取消' }).click()
    page.once('dialog', (dialog) => dialog.accept())
    await page.locator(`[data-own-model="${name}"]`).locator('xpath=..').locator('button[aria-label^="删除"]').click()
    await sleep(1500)
  },

  /** A film of the home from its panoramas: every room in turn, in a file a phone plays. */
  async film({ page, check }, base) {
    const id = await newHome(page, base)
    // Two rooms' panoramas as the tracer would have saved them, drawn here so the film has
    // something to turn across: a horizon, uprights every 30 degrees and the room's colour.
    const saved = await page.evaluate(async (id) => {
      const picture = async (colour) => {
        const canvas = document.createElement('canvas')
        canvas.width = 2048
        canvas.height = 1024
        const pen = canvas.getContext('2d')
        pen.fillStyle = colour
        pen.fillRect(0, 0, 2048, 1024)
        pen.fillStyle = '#f4efe6'
        pen.fillRect(0, 0, 2048, 512)
        pen.fillStyle = '#222'
        for (let x = 0; x < 2048; x += 2048 / 12) pen.fillRect(x, 300, 14, 420)
        pen.fillStyle = '#d4a017'
        pen.fillRect(984, 380, 80, 260)
        const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.9))
        return blob
      }
      const results = []
      for (const [name, colour] of [['客厅', '#7a3b2e'], ['卧室', '#2e5a7a']]) {
        const scene = encodeURIComponent(JSON.stringify({ name, x: 1, z: 1, heading: 0 }))
        const response = await fetch(`/api/kitchen/renders/${id}?scene=${scene}`, { method: 'POST', body: await picture(colour) })
        results.push(response.status)
      }
      window.dispatchEvent(new Event('ks-renders'))
      return results
    }, id)
    check('two panoramas are kept with the project', saved.every((status) => status === 200), saved)
    await quotePanel(page, 'customer')
    const button = page.locator('[data-testid=tour-film]')
    await button.waitFor({ timeout: 20_000 })
    check('the film is offered for the two rooms', (await button.innerText()).includes('2'), await button.innerText())
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), button.click()])
    const name = download.suggestedFilename()
    const bytes = readFileSync(await download.path())
    check('a film comes out, in a file a phone plays', /\.mp4$/.test(name) && bytes.length > 150_000, [name, bytes.length])
    // Played back: as long as two rooms take, the first room at the start and the second at the end.
    const seen = await played(page, bytes)
    check('it is as long as two rooms take', seen.duration > 11 && seen.duration < 16, seen.duration)
    check('in 720p', seen.width === 1280, seen.width)
    const [first, last] = [seen.first.rgb, seen.last.rgb]
    check('the first room is on screen at the start', first[0] > first[2] + 25, first)
    check('and the second at the end', last[2] > last[0] + 25, last)
    writeFileSync(join(OUT, 'film-first.jpg'), Buffer.from(seen.first.picture, 'base64'))
    writeFileSync(join(OUT, 'film-last.jpg'), Buffer.from(seen.last.picture, 'base64'))
    writeFileSync(join(OUT, `film.${name.split('.').pop()}`), bytes)
  },

  /** The model handed to BIM software. */
  async bim({ page, check }, base) {
    await newHome(page, base)
    await quotePanel(page, 'docs')
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      page.locator('[data-testid=export-ifc]').click(),
    ])
    const ifc = readFileSync(await download.path(), 'utf8')
    check('the file is IFC', ifc.startsWith('ISO-10303-21'))
    check('with the walls, doors and rooms of the flat', /IFCWALL/.test(ifc) && /IFCDOOR\(/.test(ifc) && /IFCSPACE\(/.test(ifc))
  },

  /** Slow: a traced picture by day, from the dialog to the finished state. */
  async still({ page, check }, base) {
    await newKitchen(page, base)
    await quotePanel(page, 'docs')
    await page.getByRole('button', { name: '高清效果图' }).click()
    await page.waitForSelector('[data-testid=render-aim]', { timeout: 120_000 })
    await page.getByRole('button', { name: '开始渲染' }).click()
    await page.waitForSelector('[data-testid=render-progress][data-state=done]', { timeout: 420_000 })
    // A picture that is not black and not blank: the middle differs from the corners.
    const spread = await page.locator('[data-testid=render-canvas]').evaluate((canvas) => {
      const probe = document.createElement('canvas')
      probe.width = 32
      probe.height = 18
      const context = probe.getContext('2d')
      context.drawImage(canvas, 0, 0, 32, 18)
      const { data } = context.getImageData(0, 0, 32, 18)
      let low = 255
      let high = 0
      for (let i = 0; i < data.length; i += 4) {
        const light = (data[i] + data[i + 1] + data[i + 2]) / 3
        low = Math.min(low, light)
        high = Math.max(high, light)
      }
      return [low, high]
    })
    check('the picture has light and dark in it', spread[1] - spread[0] > 60 && spread[1] > 150, spread)
  },

  /** Slow: every room's panorama, then the walk as the customer gets it on a phone. */
  async tour({ page, check, browser }, base) {
    const id = await newHome(page, base)
    await quotePanel(page, 'docs')
    await page.getByRole('button', { name: '高清效果图' }).click()
    await page.waitForSelector('[data-testid=render-aim]', { timeout: 120_000 })
    await page.locator('[data-mode=pano]').click()
    const sizes = await page.locator('[data-testid=pano-size] option').evaluateAll((options) => options.map((o) => o.value))
    check('the size is left to the defaults unless asked, with 6K and 8K for every room on offer', (await page.locator('[data-testid=pano-size]').inputValue()) === 'auto' && sizes.includes('6K') && sizes.includes('8K'), sizes)
    check('which says the main room gets 6K and the others 4K', /主打房间 6K，其余 4K/.test(await page.locator('[data-testid=pano-size] option:checked').innerText()))
    check('the room with the kitchen is the main one, made at 6K', /客餐厨.*6K/.test(await page.locator('[data-testid=pano-featured] option:checked').innerText()))
    // Nothing traced in this browser yet: the time is the M1's, and says so.
    const estimate = page.locator('[data-testid=pano-estimate]')
    const tourMinutes = Number(await estimate.getAttribute('data-tour')) / 60
    const oneMinutes = Number(await estimate.getAttribute('data-one')) / 60
    check('before tracing, the time the whole home will take is shown: about an hour and a quarter for four rooms', tourMinutes > 60 && tourMinutes < 80 && /全屋漫游约 1 小时/.test(await estimate.innerText()), [tourMinutes, await estimate.innerText()])
    check('and one panorama about three quarters of an hour, at the M1\'s speed as it says', oneMinutes > 40 && oneMinutes < 48 && (await estimate.innerText()).includes('M1'), oneMinutes)
    // Small, the same for every room, to be quick: then there is no main room to choose.
    await page.locator('[data-testid=pano-size]').selectOption('2K')
    check('a size chosen by hand is for every room, with no main room', (await page.locator('[data-testid=pano-featured]').count()) === 0)
    check('and the estimate follows it', Number(await estimate.getAttribute('data-tour')) / 60 < tourMinutes / 2, await estimate.getAttribute('data-tour'))
    // One room's panorama first: a quick look comes at once and has to be there to look round in,
    // over the whole picture, and turn when it is dragged; the finished one takes its place.
    await page.getByRole('button', { name: '渲染全景' }).click()
    await page.waitForSelector('[role=dialog] [data-testid=pano-viewer] canvas', { timeout: 600_000 })
    await sleep(4000)
    const progress = page.locator('[data-testid=render-progress]')
    check('the quick look is there while the finished one is traced', (await progress.getAttribute('data-state')) === 'running' && (await progress.getAttribute('data-phase')) === 'final', await progress.innerText())
    const frame = await page.locator('[data-testid=render-canvas]').boundingBox()
    const viewer = page.locator('[role=dialog] [data-testid=pano-viewer]')
    const lies = await viewer.boundingBox()
    check('the panorama covers the picture', Math.abs(lies.width - frame.width) < 2 && Math.abs(lies.height - frame.height) < 2 && lies.height > 200, [lies, frame])
    const fov = Number(await viewer.getAttribute('data-fov'))
    check('it opens at about 59° up and down in this 16:9 frame (90° across)', Math.abs(fov - 58.7) < 0.6, fov)
    const before = await viewer.screenshot()
    await page.mouse.move(lies.x + lies.width / 2, lies.y + lies.height / 2)
    await page.mouse.down()
    await page.mouse.move(lies.x + lies.width / 2 - 260, lies.y + lies.height / 2 + 20, { steps: 12 })
    await page.mouse.up()
    await sleep(800)
    const after = await viewer.screenshot()
    check('and turns when it is dragged', !before.equals(after))
    await page.waitForFunction(() => /约剩|不到 1 分钟/.test(document.querySelector('[data-testid=render-progress]')?.textContent ?? ''), null, { timeout: 120_000 }).catch(() => {})
    check('while the finished one is traced, the time left is shown', /约剩|不到 1 分钟/.test(await progress.innerText()), await progress.innerText())
    const yaw = await viewer.getAttribute('data-yaw')
    const quick = await viewer.getAttribute('data-src')
    await page.waitForSelector('[data-testid=render-progress][data-state=done]', { timeout: 900_000 })
    await sleep(3000)
    check('the finished panorama takes the quick one’s place, where one was looking', (await viewer.getAttribute('data-src')) !== quick && (await viewer.getAttribute('data-yaw')) === yaw, [quick, await viewer.getAttribute('data-src'), yaw, await viewer.getAttribute('data-yaw')])
    await page.screenshot({ path: join(OUT, 'pano-single.png') })
    await page.getByRole('button', { name: '换个角度' }).click()
    await page.waitForSelector('[data-testid=tour-all]', { timeout: 30_000 })
    await page.locator('[data-testid=tour-all]').click()
    await page.waitForSelector('[data-testid=tour-strip]', { timeout: 1_500_000 })
    check('the quick walk is there to look round while the finished rooms are traced', (await progress.getAttribute('data-state')) === 'running', await progress.innerText())
    await page.waitForSelector('[data-testid=render-progress][data-state=done]', { timeout: 2_400_000 })
    await sleep(3000)
    const stops = await page.locator('[data-tour-stop]').count()
    check('a panorama for each of the four rooms', stops === 4, stops)
    const kept = await page.evaluate((id) => fetch(`/api/kitchen/renders/${id}`).then((r) => r.json()), id)
    check('each kept with its room and its spot', kept.scenes.filter(Boolean).length === 4, kept.scenes)
    await page.locator('[role=dialog] button[aria-label=关闭]').click()
    await quotePanel(page, 'customer')
    // The same four panoramas as a film.
    const film = page.locator('[data-testid=tour-film]')
    await film.waitFor({ timeout: 20_000 })
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), film.click()])
    const bytes = readFileSync(await download.path())
    const seen = await played(page, bytes)
    check('the four rooms make a film of about 25 seconds', seen.duration > 22 && seen.duration < 29, seen.duration)
    check('small enough to send as a video', bytes.length > 1_000_000 && bytes.length < 15_500_000, bytes.length)
    writeFileSync(join(OUT, 'tour-film-first.jpg'), Buffer.from(seen.first.picture, 'base64'))
    writeFileSync(join(OUT, 'tour-film-last.jpg'), Buffer.from(seen.last.picture, 'base64'))
    writeFileSync(join(OUT, `tour-film.${download.suggestedFilename().split('.').pop()}`), bytes)
    await page.getByRole('button', { name: '生成客户链接（价格会冻结）' }).click()
    await page.waitForSelector('[data-testid=proposals] article', { timeout: 30_000 })
    const link = await page.evaluate(
      async (id) => (await fetch(`/api/kitchen/proposals/${id}`).then((r) => r.json())).proposals[0].url,
      id,
    )
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    const view = await phone.newPage()
    await view.goto(new URL(new URL(link, base).pathname, base).href, { waitUntil: 'networkidle' })
    await view.waitForSelector('[data-testid=kp-tour] canvas', { timeout: 30_000 })
    await sleep(3000)
    check('the customer gets the walk, with its rooms', (await view.locator('[data-tour-stop]').count()) === 4)
    check('and the small plan of the flat', (await view.locator('[data-testid=tour-map] polygon').count()) === 4)
    await view.locator('[data-tour-stop]').nth(2).tap()
    await sleep(2500)
    check('a tap on a room goes there', /3\/4/.test(await view.locator('[data-testid=tour-room]').innerText()))
    await phone.close()
  },

  /**
   * Power and water in the editor: the page is in the left menu; open, the points, circuits and
   * pipes show in 3D and on the plan; a point added, moved and deleted changes the circuits and,
   * with the builders' work priced, the total, each as one undo step; the drawings get a water sheet.
   */
  async mep({ page, context, check }, base) {
    await newHome(page, base)
    const tab = page.locator('[data-surface=icon-rail] button', { hasText: '水电' })
    check('the left menu has "power and water"', (await tab.count()) === 1)
    await tab.click()
    await page.waitForSelector('[data-testid=mep-panel]', { timeout: 15_000 })
    await sleep(2500)
    const plan = () => page.evaluate(() => window.__ksMep?.())
    const first = await plan()
    check('sockets, switches, lights, circuits, taps and pipes are worked out', first && first.points.length > 10 && first.lights > 5 && first.circuits > 3 && first.water.length >= 3 && first.pipes >= 3, first && { points: first.points.length, lights: first.lights, circuits: first.circuits, water: first.water.length, pipes: first.pipes })
    check('the circuits and pipes are listed with breakers, cables and metres', (await page.locator('[data-circuit]').count()) === first?.circuits && (await page.locator('[data-pipe]').count()) === first?.pipes)
    check('it says the lines are a sketch for the electrician and the plumber', (await page.locator('[data-testid=mep-note]').innerText()).includes('电工和水工'))
    const chip = async () => number(await page.locator('[data-testid=quote-chip] .font-semibold').innerText())
    await page.locator('[data-testid=mep-works-on]').click()
    await sleep(3000)
    const priced = await chip()
    const screen = (x, y, z) => page.evaluate(([x, y, z]) => window.__ksMepScreen(x, y, z), [x, y, z])
    // Add a double socket on the floor beside one there is.
    const near = first.points.find((p) => p.kind === 'socketDouble')
    const spot = await screen(near.at[0] / 1000 + 0.6, 0, near.at[1] / 1000 + 0.6)
    await page.locator('[data-mep-add=socketDouble]').click()
    await page.mouse.click(spot[0], spot[1])
    await sleep(3000)
    const added = await plan()
    check('a click on the floor adds a point', added.points.length === first.points.length + 1, [first.points.length, added.points.length])
    const withSocket = await chip()
    check('with the builders work priced, the total follows the points', withSocket > priced, [priced, withSocket])
    // Drag the panel.
    const panel = await screen(added.panel[0] / 1000, 1.5, added.panel[1] / 1000)
    await page.mouse.move(panel[0], panel[1])
    await page.mouse.down()
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(panel[0] - i * 8, panel[1] - i * 3)
      await sleep(40)
    }
    await page.mouse.up()
    await sleep(3000)
    const moved = await plan()
    check('the panel drags', Math.hypot(moved.panel[0] - added.panel[0], moved.panel[1] - added.panel[1]) > 200, [added.panel, moved.panel])
    // Pick a switch and delete it; one undo brings it back.
    const victim = moved.points.find((p) => p.kind === 'switch')
    const at = await screen(victim.at[0] / 1000, 0.9, victim.at[1] / 1000)
    await page.mouse.click(at[0], at[1])
    await page.waitForSelector('[data-testid=mep-delete]', { timeout: 5_000 }).catch(() => {})
    await page.locator('[data-testid=mep-delete]').click()
    await sleep(3000)
    const fewer = await plan()
    check('a picked point can be deleted', fewer.points.length === moved.points.length - 1)
    await page.keyboard.press('ControlOrMeta+z')
    await sleep(3000)
    check('one undo brings it back', (await plan()).points.length === moved.points.length)
    // On the plan too.
    await page.locator('button', { hasText: /^2D$/ }).first().click()
    await sleep(2500)
    check('the plan shows the points to drag', (await page.locator('[data-testid=mep-2d] [data-mep]').count()) > 20)
    await page.locator('[data-testid=mep-reset]').click()
    await sleep(3000)
    check('"back to the automatic layout" forgets the edits', (await plan()).points.length === first.points.length)
    // The drawings carry the water.
    const id = new URL(page.url()).pathname.split('/').pop()
    const sheet = await context.newPage()
    await sheet.goto(`${base}/drawings/${id}`, { waitUntil: 'networkidle' })
    await sheet.waitForSelector('[data-testid=plumbing-plan]', { timeout: 60_000 }).catch(() => {})
    check('the drawings have a water sheet with its pipes', (await sheet.locator('[data-testid=plumbing-plan] [data-pipe]').count()) >= 3)
    await sheet.close()
  },

  /**
   * The first minute and the furniture: one click from the first page to a priced design, nothing
   * asked; a selected piece drags, shows how far the walls are, settles against one, says why it
   * cannot go into one; its bar replaces it with one of its kind, in place, undone in one step.
   */
  async furniture({ page, check }, base) {
    await page.goto(base, { waitUntil: 'networkidle' })
    check('the first page has one main action', (await page.locator('[data-testid=quick-start]').count()) === 1)
    const tasks = await page.locator('[data-task]').count()
    check('and at most three starts beside it', tasks > 0 && tasks <= 3, tasks)
    check('the other starts are folded away', !(await page.locator('[data-testid=more-starts]').evaluate((d) => d.open)))
    let clicks = 0
    let asked = 0
    let loading = 0
    await page.locator('[data-testid=quick-start]').click()
    clicks++
    // Anything asked would be a dialog with fields; the editor's wait says what the three steps are.
    for (let i = 0; i < 60 && !/\/project\//.test(page.url()); i++) {
      asked = Math.max(asked, await page.locator('dialog[open] input, dialog[open] select').count())
      await sleep(250)
    }
    for (let i = 0; i < 80 && (await page.locator('[data-testid=quote-chip]').count()) === 0; i++) {
      loading = Math.max(loading, await page.locator('[data-testid=editor-loading] li').count())
      await sleep(250)
    }
    await page.waitForSelector('[data-testid=quote-chip]', { timeout: 60_000 })
    const total = number(await page.locator('[data-testid=quote-chip] .font-semibold').innerText())
    check('from the first page to a priced design: at most three clicks, nothing asked', clicks <= 3 && asked === 0 && total > 100_000, { clicks, asked, total })
    check('while it opens, the wait shows the three steps', loading === 3, loading)
    const sample = page.locator('[data-testid=sample-prices]')
    check('the total says the prices are samples, and leads to the price list', (await sample.count()) === 1 && (await sample.getAttribute('href')) === '/prices')
    await sleep(6000)
    await page.waitForFunction(() => typeof window.__ksScreen === 'function', null, { timeout: 30_000 })

    const node = (id) => page.evaluate((id) => window.__ksNodes()[id], id)
    const guide = () =>
      page.evaluate(() => {
        const g = window.__ksGuide()
        return g && { z: g.footprint.z, back: g.gaps.find((gap) => gap.side === 'back')?.gap, ok: g.verdict.placeable, why: g.verdict.reason }
      })
    const sofa = await page.evaluate(() => Object.values(window.__ksNodes()).find((n) => n.type === 'item' && n.asset.id === 'ks-sofa-m-2'))
    const at = await page.evaluate((id) => window.__ksScreen(id), sofa.id)
    await page.mouse.click(at[0], at[1])
    await page.waitForSelector('[data-testid=item-toolbar]', { timeout: 10_000 }).catch(() => {})
    const buttons = await page.locator('[data-testid=item-toolbar] button').evaluateAll((all) => all.map((b) => b.dataset.testid))
    check('a selected piece has its bar: replace, duplicate, turn, delete', JSON.stringify(buttons) === JSON.stringify(['item-replace', 'item-duplicate', 'item-turn', 'item-delete']), buttons)
    await page.locator('[data-testid=item-replace]').hover()
    await sleep(300)
    const tip = await page.locator('[data-testid=item-replace]').innerText()
    check('hovering a button names it and its key', tip.includes('替换') && tip.includes('Q'), tip)

    // Where the layout put it, it may stay: nothing under the window is in its way.
    await page.mouse.move(at[0], at[1])
    await page.mouse.down()
    await page.mouse.move(at[0] + 8, at[1])
    await sleep(200)
    await page.mouse.move(at[0], at[1])
    await sleep(400)
    const home = await guide()
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await sleep(800)
    check('picked up where the layout put it, the sofa may be put back there', home?.ok === true, home)
    // Drag the selected sofa into the room: it moves, and the distances to the walls are drawn.
    await page.mouse.move(at[0], at[1])
    await page.mouse.down()
    let y = at[1]
    let gaps = 0
    for (let i = 0; i < 60; i++) {
      y += 4
      await page.mouse.move(at[0], y)
      await sleep(40)
      gaps = Math.max(gaps, await page.locator('[data-testid=wall-gap]').count())
      const g = await guide()
      if (g && g.z > sofa.position[2] + 0.6) break
    }
    check('while it moves, its distances to the walls are on the floor in millimetres', gaps >= 2, gaps)
    await page.mouse.up()
    await sleep(1200)
    const moved = await node(sofa.id)
    check('a selected piece of furniture can be dragged', Math.abs(moved.position[2] - sofa.position[2]) > 0.4, { from: sofa.position, to: moved.position })

    // Back toward the wall: within reach it settles flat against it.
    const here = () => page.evaluate((id) => window.__ksScreen(id), sofa.id)
    const drag = async (dx, dy, until) => {
      // Where the sofa is on the screen now, and picked, so the press carries it.
      const from = await here()
      if ((await page.locator('[data-testid=item-toolbar]').count()) === 0) {
        await page.mouse.click(from[0], from[1])
        await sleep(600)
      }
      await page.mouse.move(from[0], from[1])
      await page.mouse.down()
      let found = null
      for (let i = 1; i <= 120 && !found; i++) {
        await page.mouse.move(from[0] + dx * i, from[1] + dy * i)
        await sleep(40)
        const g = await guide()
        if (g && until(g)) found = { ...g, reason: await page.locator('[data-testid=placement-reason]').innerText().catch(() => '') }
      }
      await page.keyboard.press('Escape')
      await page.mouse.up()
      await sleep(1000)
      return found
    }
    const snapped = await drag(0, -2, (g) => g.back !== undefined && Math.abs(g.back) < 0.001)
    check('near a wall it settles flat against it', snapped !== null)
    // Sideways into the next wall: refused, with the reason in a sentence.
    const refused = await drag(4, 0, (g) => g.why === 'wall')
    check('pushed into the wall it is refused, and says why', refused?.reason.includes('墙'), refused)
    // Past the wall, out of the flat: refused too, and says so.
    const outside = await drag(0, -4, (g) => g.why === 'outside')
    check('dragged out of the flat it is refused, and says why', outside?.reason.includes('房间外面'), outside)
    const kept = await node(sofa.id)
    check('Esc puts it back where it was', Math.abs(kept.position[2] - moved.position[2]) < 1e-6 && Math.abs(kept.position[0] - moved.position[0]) < 1e-6, kept.position)

    // Replace: only sofas, the original first; a swap keeps the place and the turn, and the total.
    const at2 = await here()
    await page.mouse.click(at2[0], at2[1])
    await page.waitForSelector('[data-testid=item-toolbar]', { timeout: 10_000 }).catch(() => {})
    await page.locator('[data-testid=item-replace]').click()
    await page.waitForSelector('[data-testid=replace-panel]', { timeout: 10_000 }).catch(() => {})
    const offered = await page.locator('[data-replace-id]').evaluateAll((all) => all.map((b) => b.dataset.replaceId))
    check('replace offers only the same kind, the original first', offered.length >= 3 && offered[0] === 'ks-sofa-m-2' && offered.every((id) => id.includes('sofa')), offered)
    check('the original is marked', (await page.locator('[data-testid=replace-original]').count()) === 1)
    const priced = number(await page.locator('[data-testid=quote-chip] .font-semibold').innerText())
    await page.locator(`[data-replace-id="${offered[1]}"]`).click()
    await sleep(1200)
    await page.locator(`[data-replace-id="${offered[2]}"]`).click()
    await sleep(1200)
    const swapped = await node(sofa.id)
    check('a click swaps it in where it stood, facing the same way', swapped.asset.id === offered[2] && swapped.position.every((v, i) => Math.abs(v - kept.position[i]) < 1e-6) && JSON.stringify(swapped.rotation) === JSON.stringify(kept.rotation), { asset: swapped.asset.id, position: swapped.position, rotation: swapped.rotation })
    const afterSwap = number(await page.locator('[data-testid=quote-chip] .font-semibold').innerText())
    check('furniture is not priced: the total stays', afterSwap === priced, { priced, afterSwap })
    await page.keyboard.press('ControlOrMeta+z')
    await sleep(1200)
    check('however many were tried, one undo brings the original back', (await node(sofa.id)).asset.id === 'ks-sofa-m-2', (await node(sofa.id)).asset.id)
    await page.locator(`[data-replace-id="${offered[1]}"]`).click()
    await sleep(1200)
    await page.locator('[data-testid=replace-restore]').click()
    await sleep(1200)
    check('"put the original back" does', (await node(sofa.id)).asset.id === 'ks-sofa-m-2')
    await page.locator('[data-testid=item-turn]').click()
    await sleep(800)
    check('turn is a quarter', Math.abs((await node(sofa.id)).rotation[1] - kept.rotation[1] - Math.PI / 2) < 1e-6)

    // On the plan the same rules: it settles against a wall, the distances are drawn, a wall or the
    // outside refuses it with the reason, and a refused drop leaves it where it was.
    await page.keyboard.press('ControlOrMeta+z')
    await sleep(800)
    await page.locator('button', { hasText: /^2D$/ }).first().click()
    await page.waitForFunction(() => typeof window.__ksPlanScreen === 'function', null, { timeout: 15_000 })
    await sleep(2000)
    const planAt = (x, z) => page.evaluate(([x, z]) => window.__ksPlanScreen(x, z), [x, z])
    const plan = () =>
      page.evaluate(() => {
        const g = window.__ksGuide()
        return g && { x: g.footprint.x, z: g.footprint.z, ok: g.verdict.placeable, why: g.verdict.reason, gaps: Object.fromEntries(g.gaps.map((gap) => [gap.side, { gap: gap.gap, dir: gap.dir }])) }
      })
    // Presses the sofa where it is on the plan and carries it, a step at a time, towards `to(i)`.
    const drag2d = async (to, until) => {
      const from = (await node(sofa.id)).position
      const start = await planAt(from[0], from[2])
      await page.mouse.click(start[0], start[1])
      await sleep(600)
      await page.mouse.move(start[0], start[1])
      await page.mouse.down()
      let found = null
      let labels = 0
      for (let i = 1; i <= 120 && !found; i++) {
        const [x, z] = to(from, i)
        const at = await planAt(x, z)
        await page.mouse.move(at[0], at[1])
        await sleep(40)
        labels = Math.max(labels, await page.locator('[data-testid=plan-gap]').count())
        const g = await plan()
        if (g && until(g)) found = { ...g, labels, reason: await page.locator('[data-testid=plan-reason]').textContent().catch(() => '') }
      }
      await page.mouse.up()
      await sleep(1200)
      return { found, from, to: (await node(sofa.id)).position }
    }
    const before2d = await node(sofa.id)
    check('back on the plan the turn is undone', Math.abs(before2d.rotation[1] - kept.rotation[1]) < 1e-6, before2d.rotation)
    check('nothing is drawn on the plan before a drag', (await plan()) === null && (await page.locator('[data-testid=plan-gap]').count()) === 0)
    // Its back towards the wall behind it, a centimetre a step: within reach it settles flat against it.
    const behind = [Math.sin(before2d.rotation[1]), -Math.cos(before2d.rotation[1])]
    const settle = await drag2d(([x, , z], i) => [x + behind[0] * 0.01 * i, z + behind[1] * 0.01 * i], (g) => g.ok && Math.abs(g.gaps.back?.gap ?? 1) < 0.001)
    check('on the plan, near a wall it settles flat against it and the distances are drawn', settle.found !== null && settle.found.labels >= 2, settle.found)
    check('dropped there, it stays against the wall', settle.found && Math.hypot(settle.to[0] - settle.found.x, settle.to[2] - settle.found.z) < 1e-6, { found: settle.found, to: settle.to })
    check('the drawing goes when it is dropped', (await plan()) === null && (await page.locator('[data-testid=plan-gap]').count()) === 0)
    // Sideways into the next wall: refused with the reason, and dropped there it goes back.
    const side = [-behind[1], behind[0]]
    const wall = await drag2d(([x, , z], i) => [x + side[0] * 0.03 * i, z + side[1] * 0.03 * i], (g) => g.why === 'wall')
    check('on the plan, pushed into a wall it is refused and says why', wall.found?.reason.includes('墙'), wall.found)
    check('dropped in the wall, it goes back where it was', Math.hypot(wall.to[0] - wall.from[0], wall.to[2] - wall.from[2]) < 1e-6, { from: wall.from, to: wall.to })
    // Out through the wall behind it, out of the flat: refused too.
    const out = await drag2d(([x, , z], i) => [x + behind[0] * 0.03 * i, z + behind[1] * 0.03 * i], (g) => g.why === 'outside')
    check('on the plan, dragged out of the flat it is refused and says why', out.found?.reason.includes('房间外面'), out.found)
    check('dropped outside, it goes back where it was', Math.hypot(out.to[0] - out.from[0], out.to[2] - out.from[2]) < 1e-6, { from: out.from, to: out.to })

    // An empty project is still a room.
    await allStarts(page, base)
    await page.locator('[data-start=blank]').click()
    await page.locator('dialog[open] button', { hasText: '创建' }).click()
    await page.waitForURL(/\/project\//, { timeout: 90_000 })
    await page.waitForSelector('[data-surface=icon-rail]', { timeout: 90_000 })
    await sleep(3000)
    const blank = Object.values((await savedScene(page, new URL(page.url()).pathname.split('/').pop())).graph.nodes)
    const count = (type) => blank.filter((n) => n.type === type).length
    check('an empty project opens on one room, no cabinets', count('zone') === 1 && count('wall') >= 4 && count('cabinet') === 0, { zones: count('zone'), walls: count('wall'), cabinets: count('cabinet') })
  },

  /**
   * The customer's page on a phone, with the most a page can carry (every line, three tiers, a long
   * name, the shop's phone): nothing wider than the screen, every part there, no button on two
   * lines, no tiny print, in all four languages; and the walk through the rooms turned by a finger.
   */
  async phone({ page, check, browser }, base) {
    const id = await newHome(page, base)
    const before = await page.evaluate(async (id) => {
      const book = await fetch('/api/kitchen/prices').then((r) => r.json())
      await fetch('/api/kitchen/prices', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...book, company: { ...book.company, phone: book.company.phone || '+7 701 555 12 34', address: book.company.address || 'Алматы, проспект Абая 150, офис 12' } }),
      })
      const options = await fetch(`/api/kitchen/options/${id}`).then((r) => r.json())
      await fetch(`/api/kitchen/options/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...options, customer: { ...options.customer, name: 'Айгерим Нурлановна Сатпаева-Жумабекова' } }),
      })
      const picture = async (colour, width, height) => {
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const pen = canvas.getContext('2d')
        pen.fillStyle = colour
        pen.fillRect(0, 0, width, height)
        pen.fillStyle = '#f4efe6'
        pen.fillRect(0, 0, width, height / 2)
        pen.fillStyle = '#222'
        for (let x = 0; x < width; x += width / 12) pen.fillRect(x, height * 0.3, 14, height * 0.4)
        return new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.9))
      }
      const saved = []
      for (const [name, colour] of [['Кухня-гостиная', '#7a3b2e'], ['Спальня', '#2e5a7a']]) {
        const scene = encodeURIComponent(JSON.stringify({ name, x: 1, z: 1, heading: 0 }))
        saved.push((await fetch(`/api/kitchen/renders/${id}?scene=${scene}`, { method: 'POST', body: await picture(colour, 2048, 1024) })).status)
      }
      saved.push((await fetch(`/api/kitchen/renders/${id}`, { method: 'POST', body: await picture('#556b2f', 1600, 1000) })).status)
      window.dispatchEvent(new Event('ks-renders'))
      return { book, saved }
    }, id)
    check('two panoramas and a picture are kept', before.saved.every((status) => status === 200), before.saved)
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForSelector('[data-testid=quote-chip]', { timeout: 90_000 })
    await sleep(5000)
    await quotePanel(page, 'customer')
    const proposals = page.locator('[data-testid=proposals]')
    await proposals.locator('select').first().selectOption('lines')
    if ((await proposals.locator('input[type=checkbox]').count()) > 0) await proposals.locator('input[type=checkbox]').first().check()
    await page.getByRole('button', { name: '生成客户链接（价格会冻结）' }).click()
    await page.waitForSelector('[data-testid=proposals] article', { timeout: 30_000 })
    const link = await page.evaluate(async (id) => (await fetch(`/api/kitchen/proposals/${id}`).then((r) => r.json())).proposals[0].url, id)
    // The shop's own details as they were, for the scenarios after this one.
    await page.evaluate((book) => fetch('/api/kitchen/prices', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(book) }), before.book)

    const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ru-RU' })
    const view = await phone.newPage()
    const problems = []
    view.on('pageerror', (error) => problems.push(String(error).slice(0, 200)))
    const path = new URL(link).pathname
    for (const lang of ['ru', 'kk', 'zh', 'en']) {
      // `#shop`: the shop looking, so these visits are not counted as the customer's.
      await view.goto(`${base}${path}?lang=${lang}#shop`, { waitUntil: 'networkidle' })
      await view.waitForSelector('[data-testid=kp-tour] canvas', { timeout: 30_000 })
      await sleep(1500)
      const seen = await view.evaluate(() => {
        const width = window.innerWidth
        const inScroller = (element) => {
          for (let up = element.parentElement; up && up !== document.body; up = up.parentElement)
            if (/auto|scroll|hidden/.test(getComputedStyle(up).overflowX) && up.scrollWidth > up.clientWidth + 1) return true
          return false
        }
        const name = (element) => `${element.tagName.toLowerCase()}.${String(element.className).split(' ')[0]} "${element.textContent.trim().slice(0, 30)}"`
        const wide = []
        const small = []
        for (const element of document.querySelectorAll('main *')) {
          const box = element.getBoundingClientRect()
          if (box.width === 0 || box.height === 0) continue
          if ((box.right > width + 0.5 || box.left < -0.5) && !inScroller(element)) wide.push(name(element))
          const text = [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())
          if (text && parseFloat(getComputedStyle(element).fontSize) < 12) small.push(name(element))
        }
        // A label on two lines: one of its words sits lower than another.
        const wrapped = []
        for (const button of document.querySelectorAll('main button, main a.kp-button, main [data-testid=kp-tour] span')) {
          const middles = []
          const words = document.createTreeWalker(button, NodeFilter.SHOW_TEXT)
          for (let node = words.nextNode(); node; node = words.nextNode()) {
            const range = document.createRange()
            range.selectNodeContents(node)
            for (const r of range.getClientRects()) if (r.width > 1) middles.push(r.top + r.height / 2)
          }
          if (middles.length > 1 && Math.max(...middles) - Math.min(...middles) > 8) wrapped.push(name(button))
        }
        const select = document.querySelector('.kp-head select')
        const option = select.options[select.selectedIndex].textContent
        const probe = document.createElement('span')
        probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${getComputedStyle(select).font}`
        probe.textContent = option
        document.body.append(probe)
        const needed = probe.getBoundingClientRect().width
        probe.remove()
        const parts = {
          tour: !!document.querySelector('[data-testid=kp-tour] canvas'),
          picture: !!document.querySelector('[data-testid=kp-picture]'),
          total: !!document.querySelector('[data-testid=kp-total]'),
          finishes: !!document.querySelector('.kp-finishes li'),
          lines: document.querySelectorAll('.kp-line').length > 3,
          tiers: !!document.querySelector('[data-testid=kp-tiers]'),
          accept: !!document.querySelector('.kp-answer button[type=submit]'),
          call: !!document.querySelector('.kp-contact a[href^="tel:"]'),
        }
        return { scroll: document.documentElement.scrollWidth, wide, small: [...new Set(small)], wrapped, language: select.getBoundingClientRect().width - needed, parts }
      })
      check(`${lang}: nothing wider than the phone`, seen.scroll <= 375 && seen.wide.length === 0, [seen.scroll, ...seen.wide.slice(0, 4)])
      check(`${lang}: every part of the page is there`, Object.values(seen.parts).every(Boolean), seen.parts)
      check(`${lang}: no button or label on two lines`, seen.wrapped.length === 0, seen.wrapped.slice(0, 4))
      check(`${lang}: no print smaller than 12 px`, seen.small.length === 0, seen.small.slice(0, 4))
      check(`${lang}: the language picker is not cut`, seen.language >= 20, seen.language)
      await view.screenshot({ path: join(OUT, `phone-${lang}.png`), fullPage: true })
    }

    // A finger turns the room; the page itself does not move, and the view stays where it was left.
    const viewer = view.locator('[data-testid=kp-tour] [data-testid=pano-viewer]')
    await view.evaluate(() => window.scrollTo(0, 0))
    await sleep(2500)
    const box = await viewer.boundingBox()
    const touch = await phone.newCDPSession(view)
    const drag = async (dx) => {
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      for (let step = 1; step <= 12; step++) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * step) / 12, y: y + step }] })
        await sleep(16)
      }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await sleep(400)
      return Number(await viewer.getAttribute('data-yaw'))
    }
    const scrolled = await view.evaluate(() => window.scrollY)
    const first = await drag(120)
    await sleep(1200)
    const still = Number(await viewer.getAttribute('data-yaw'))
    const second = await drag(-160)
    check('a finger turns the room', Number.isFinite(first) && first - second > 0.25, [first, second])
    check('and it stays where the finger left it', still === first, [first, still])
    check('the page does not scroll instead', (await view.evaluate(() => window.scrollY)) === scrolled)
    await viewer.screenshot({ path: join(OUT, 'phone-turned.png') })
    check('the phone page reports nothing', problems.length === 0, problems)
    await phone.close()
  },

  /** Buying the materials in: orders by supplier, one printed, sent, confirmed by its link, taken in. */
  async purchase({ page, context, check, browser }, base) {
    const id = await newHome(page, base)
    await quotePanel(page, 'customer')
    const make = page.locator('[data-testid=po-make]')
    await make.scrollIntoViewIfNeeded()
    await page.waitForFunction(() => !document.querySelector('[data-testid=po-make]')?.disabled, null, { timeout: 20_000 })
    await make.click()
    await page.waitForSelector('[data-testid=po-order]', { timeout: 20_000 })
    const orders = page.locator('[data-testid=po-order]')
    const kinds = await orders.evaluateAll((all) => all.map((order) => order.dataset.category))
    check('the materials are split into at least two orders', kinds.length >= 2 && new Set(kinds).size === kinds.length, kinds)
    check('every order starts as a draft', (await orders.evaluateAll((all) => all.every((order) => order.dataset.status === 'draft'))))
    const sold = number(await page.locator('[data-testid=quote-total]').innerText())
    const made = await page.evaluate((id) => fetch(`/api/kitchen/purchases/${id}`).then((r) => r.json()), id)
    const bought = made.orders.reduce((sum, order) => sum + order.total, 0)
    check('the orders are at purchase prices, below what the customer pays', bought > 0 && bought < sold, [bought, sold])
    check('no order carries what the customer pays', !JSON.stringify(made.orders).includes('"price"'))
    const first = orders.first()

    // The shop's copy, to print or keep as a PDF, and as a spreadsheet.
    const [sheet] = await Promise.all([context.waitForEvent('page'), first.locator('[data-testid=po-print]').click()])
    await sheet.waitForSelector('[data-testid=po-sheet]', { timeout: 30_000 })
    const printed = number(await sheet.locator('[data-testid=po-total]').innerText())
    check('the printed order has its lines and its sum', (await sheet.locator('[data-testid=po-line]').count()) === made.orders[0].lines.length && printed === made.orders[0].total, [printed, made.orders[0].total])
    // The spreadsheet writer is loaded on the first click; a busy development server takes a while.
    const [file] = await Promise.all([sheet.waitForEvent('download', { timeout: 60_000 }), sheet.locator('[data-testid=po-excel]').click()])
    check('and it comes as an Excel file', file.suggestedFilename() === `${made.orders[0].number}.xlsx`, file.suggestedFilename())
    await sheet.close()

    // Sent: a link for the supplier, who has no account and signs in nowhere.
    await first.locator('[data-move=sent]').click()
    await page.waitForSelector('[data-testid=po-order] [data-testid=po-copy]', { timeout: 20_000 })
    check('a sent order says so', (await first.getAttribute('data-status')) === 'sent')
    const link = await first.locator('[data-testid=po-copy]').getAttribute('data-url')
    check('and gives a link to send', /\/po\/[\w-]{22}$/.test(link ?? ''), link)
    const stranger = await browser.newContext({ locale: 'zh-CN', viewport: { width: 390, height: 844 } })
    const view = await stranger.newPage()
    const problems = []
    view.on('pageerror', (error) => problems.push(String(error).slice(0, 200)))
    await view.goto(`${base}${new URL(link).pathname}`, { waitUntil: 'networkidle' })
    await view.waitForSelector('[data-testid=po-sheet]', { timeout: 30_000 })
    const scene = await savedScene(page, id)
    // Money is grouped with no-break spaces; read with plain ones so the comparison cannot miss.
    const seen = (await view.locator('body').innerText()).replace(/ /g, ' ')
    check('the supplier sees the order without signing in', (await view.locator('[data-testid=po-number]').innerText()) === made.orders[0].number)
    check('the page shows money as the shop writes it', seen.includes(String(made.orders[0].total).replace(/\B(?=(\d{3})+$)/g, ' ')))
    check("the supplier's page has no project name, no customer and no selling price", !seen.includes(scene.name) && !seen.includes(String(sold).replace(/\B(?=(\d{3})+$)/g, ' ')), scene.name)
    check('the page is kept out of search engines', (await view.locator('meta[name=robots]').getAttribute('content'))?.includes('noindex'))
    await view.locator('[data-testid=po-answer] input').fill('周三送到')
    await view.locator('[data-testid=po-confirm]').click()
    await view.waitForSelector('[data-testid=po-answered]', { timeout: 20_000 })
    check('the supplier confirms', (await view.locator('[data-testid=po-status]').innerText()) === '供应商已确认')
    await view.goto(`${base}/po/${'x'.repeat(22)}`, { waitUntil: 'networkidle' })
    check('a made-up link leads nowhere', (await view.locator('[data-testid=po-gone]').count()) === 1)
    check("the supplier's page reports nothing", problems.length === 0, problems)
    await stranger.close()

    // Back at the shop: the answer shows, the goods come in, the project says how far it got.
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await page.waitForFunction(() => document.querySelector('[data-testid=po-order]')?.dataset.status === 'confirmed', null, { timeout: 20_000 }).catch(() => {})
    check('the shop sees it confirmed', (await first.getAttribute('data-status')) === 'confirmed')
    check("with the supplier's note", (await first.innerText()).includes('周三送到'))
    await first.locator('[data-move=arrived]').click()
    await page.waitForFunction(() => document.querySelector('[data-testid=po-order]')?.dataset.status === 'arrived', null, { timeout: 20_000 }).catch(() => {})
    check('and takes the goods in', (await first.getAttribute('data-status')) === 'arrived')
    const progress = `采购 1/${kinds.length} 已到货`
    check('the quote panel says how far the buying got', (await page.locator('[data-testid=po-progress]').innerText()) === progress, await page.locator('[data-testid=po-progress]').innerText())
    // A second order goes out, and is still out when the project is deleted.
    const second = orders.nth(1)
    await second.locator('[data-move=sent]').click()
    await second.locator('[data-testid=po-copy]').waitFor({ timeout: 20_000 })
    const secondLink = new URL(await second.locator('[data-testid=po-copy]').getAttribute('data-url')).pathname
    await page.goto(`${base}/orders`, { waitUntil: 'networkidle' })
    const card = page.locator('article', { has: page.locator(`a[href="/project/${id}"]`) })
    check('so does the project on the order board', (await card.locator('[data-testid=purchase-progress]').innerText()) === progress)

    // The project is deleted: the supplier still opens what was sent, and learns it is off.
    const deleted = await page.evaluate((id) => fetch(`/api/scenes/${id}`, { method: 'DELETE' }).then((r) => r.status), id)
    check('the project is deleted', deleted === 204, deleted)
    const later = await browser.newContext({ locale: 'zh-CN' })
    const look = await later.newPage()
    await look.goto(`${base}${secondLink}`, { waitUntil: 'networkidle' })
    check('the supplier still opens the order of a deleted project', (await look.locator('[data-testid=po-sheet]').count()) === 1)
    const banner = (await look.locator('[data-testid=po-cancelled]').count()) === 1 ? await look.locator('[data-testid=po-cancelled]').innerText() : ''
    check('it says at the top that the shop cancelled it, and when', /^门店已取消这张采购单（\d{4}-\d\d-\d\d \d\d:\d\d）/.test(banner), banner)
    check('and nobody can confirm it any more', (await look.locator('[data-testid=po-confirm]').count()) === 0 && (await look.locator('[data-testid=po-status]').innerText()) === '门店已取消')
    const refused = await look.evaluate((key) => fetch(`/api/po/${key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'confirm', note: '' }) }).then((r) => r.status), secondLink.split('/po/')[1])
    check('not even by its address', refused === 409, refused)
    await look.goto(`${base}${new URL(link).pathname}`, { waitUntil: 'networkidle' })
    check('what arrived stays as it was', (await look.locator('[data-testid=po-status]').innerText()) === '已到货' && (await look.locator('[data-testid=po-cancelled]').count()) === 0)
    await later.close()

    await page.goto(`${base}/admin`, { waitUntil: 'networkidle' })
    check('the administrator sees what was bought, by month and supplier', (await page.locator('[data-testid=purchase-totals] tbody tr').count()) >= 1)
    const called = await page.locator('[data-testid=po-cancelled-amount]').evaluateAll((cells) => cells.map((cell) => Number(cell.dataset.value)))
    check('and what was called off in a column of its own', called.some((value) => value >= made.orders[1].total), called)
  },

  /**
   * The price list's Excel carries the builders' rates: out with their units, one changed in the
   * file comes back and is listed, and once saved the quote prices the work at it. The shop's
   * prices are put back as they were at the end.
   */
  async priceExcel({ page, context, check }, base) {
    await newHome(page, base)
    await quotePanel(page, 'price')
    await page.locator('label', { hasText: '含装修施工' }).click()
    await sleep(1500)
    const doors = async () => {
      const line = (await page.locator('[data-fold=price] li').allInnerTexts()).find((text) => text.startsWith('室内门安装')) ?? ''
      const [, count, amount] = line.split('\n')
      return { count: number(count), amount: number(amount) }
    }
    const before = await doors()
    const sheet = await context.newPage()
    const book = () => sheet.evaluate(() => fetch('/api/kitchen/prices', { cache: 'no-store' }).then((response) => response.json()))
    await sheet.goto(`${base}/prices`, { waitUntil: 'networkidle' })
    const kept = await book()
    try {
      check('the Excel part says the builders rates are in the table', (await sheet.locator('[data-testid=price-excel-works]').innerText()).includes('works.'))
      const [download] = await Promise.all([sheet.waitForEvent('download'), sheet.getByRole('button', { name: '下载表格' }).click()])
      const original = join(OUT, 'prices-original.xlsx')
      await download.saveAs(original)
      const { unzipSync, zipSync, strFromU8, strToU8 } = await import('fflate')
      const files = unzipSync(new Uint8Array(readFileSync(original)))
      const strings = [...strFromU8(files['xl/sharedStrings.xml']).matchAll(/<si>(.*?)<\/si>/gs)].map((m) => m[1].replace(/<[^>]+>/g, ''))
      const xml = strFromU8(files['xl/worksheets/sheet1.xml'])
      const row = (code) => xml.match(new RegExp(`<c r="A(\\d+)"[^>]*t="s"[^>]*><v>${strings.indexOf(code)}</v>`))?.[1]
      const cell = (code, column) => xml.match(new RegExp(`<c r="${column}${row(code)}"[^>]*><v>([^<]*)</v>`))?.[1]
      const text = (code, column) => strings[Number(cell(code, column))]
      const rows = { 'works.floorTile': 'm²', 'works.cable25': 'm', 'works.doorInstall': '个' }
      check('the table has the builders rates with their units', Object.entries(rows).every(([code, unit]) => text(code, 'C') === unit) && text('works.doorInstall', 'B') === '室内门安装', Object.keys(rows).map((code) => [text(code, 'B'), text(code, 'C'), cell(code, 'D')]))
      const rate = Number(cell('works.doorInstall', 'D'))
      check('at the rate the quote uses', rate === kept.works.doorInstall && before.amount === before.count * rate && before.count > 0, { rate, before })
      const raised = rate + 3000
      files['xl/worksheets/sheet1.xml'] = strToU8(xml.replace(new RegExp(`(<c r="D${row('works.doorInstall')}"[^>]*><v>)[^<]*`), `$1${raised}`))
      const edited = join(OUT, 'prices-edited.xlsx')
      writeFileSync(edited, zipSync(files))
      // Back in: listed before anything changes, applied, then saved.
      const upload = async (file) => {
        await sheet.locator('[data-testid=price-file]').setInputFiles(file)
        await sheet.waitForSelector('[data-testid=price-import]', { timeout: 15_000 })
        return sheet.locator('[data-testid=price-import] tr').allInnerTexts()
      }
      const listed = await upload(edited)
      check('the page lists the one rate the file changes, before and after', listed.length === 1 && listed[0].includes('室内门安装') && listed[0].includes(String(rate)) && listed[0].includes(String(raised)), listed)
      check('nothing is saved yet', (await book()).works.doorInstall === rate)
      await sheet.locator('[data-testid=price-import] button', { hasText: '套用 1 处改动' }).click()
      await sheet.getByRole('button', { name: '保存', exact: true }).click()
      await sheet.getByText('已保存').waitFor({ timeout: 10_000 })
      check('saved, the shop has the new rate', (await book()).works.doorInstall === raised)
      // The quote takes it up once the project is opened again.
      // The editor page's load event can take longer than a reload waits; the price chip says it is up.
      await page.reload({ waitUntil: 'commit' })
      await page.waitForSelector('[data-testid=quote-chip]', { timeout: 90_000 })
      await sleep(7000)
      await quotePanel(page, 'price')
      const works = page.locator('label', { hasText: '含装修施工' }).locator('input')
      if (!(await works.isChecked())) await page.locator('label', { hasText: '含装修施工' }).click()
      await sleep(1500)
      const after = await doors()
      check('and the quote prices the doors at it', after.count === before.count && after.amount === after.count * raised, { before, after, raised })
      // The file as it was downloaded puts the rate back.
      const back = await upload(original)
      check('the table as it was downloaded lists the rate going back', back.length === 1 && back[0].includes(String(raised)) && back[0].includes(String(rate)), back)
      await sheet.locator('[data-testid=price-import] button', { hasText: '套用 1 处改动' }).click()
      await sheet.getByRole('button', { name: '保存', exact: true }).click()
      await sheet.getByText('已保存').waitFor({ timeout: 10_000 })
      check('saved again, the rate is back', (await book()).works.doorInstall === rate)
    } finally {
      // Whatever happened above, the shop's prices are left as they were.
      await sheet.evaluate((book) => fetch('/api/kitchen/prices', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(book) }), kept)
      await sheet.close()
    }
  },

  /**
   * Plans that come as a PDF or as a WEBP picture, and the item library's favourites and recent
   * pieces. The PDF is written here: a cover sheet, then the flat of `ocr` (its walls drawn as
   * shapes, the rooms' names and areas as a picture on the page). A PDF that asks for a password or
   * cannot be read says so; page 2 of the good one is chosen, read and built, and only a picture of
   * it reaches the server. The WEBP is the flat of `picture`. In the library a piece is starred,
   * another placed and found among the recent ones, and the starred one placed from the favourites.
   */
  async plans({ page, check }, base) {
    /** A PDF written by hand: pages of drawing operators and JPEG pictures; or one that asks for a password. */
    const pdfFile = (pages, { password = false } = {}) => {
      const objects = ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', null]
      const stream = (head, bytes) => Buffer.concat([Buffer.from(`<< ${head}/Length ${bytes.length} >>\nstream\n`), bytes, Buffer.from('\nendstream')])
      const kids = []
      for (const sheet of pages) {
        const named = (sheet.images ?? []).map((image) => {
          objects.push(stream(`/Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode `, image.jpeg))
          return `/${image.name} ${objects.length} 0 R`
        })
        objects.push(stream('', Buffer.from(sheet.content)))
        objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${sheet.width} ${sheet.height}] /Resources << /Font << /F1 1 0 R >> /XObject << ${named.join(' ')} >> >> /Contents ${objects.length} 0 R >>`)
        kids.push(objects.length)
      }
      objects[1] = `<< /Type /Pages /Kids [${kids.map((kid) => `${kid} 0 R`).join(' ')}] /Count ${kids.length} >>`
      objects.push('<< /Type /Catalog /Pages 2 0 R >>')
      const root = objects.length
      // Any key that is not the empty password's: the document opens for nobody without one.
      if (password) objects.push(`<< /Filter /Standard /V 1 /R 2 /O <${'5a'.repeat(32)}> /U <${'c3'.repeat(32)}> /P -44 >>`)
      const parts = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')]
      const offsets = []
      let at = parts[0].length
      objects.forEach((body, i) => {
        const part = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(body) ? body : Buffer.from(body), Buffer.from('\nendobj\n')])
        offsets.push(at)
        at += part.length
        parts.push(part)
      })
      const id = '0e2e'.repeat(8)
      const xref = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
      parts.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${xref}trailer\n<< /Size ${objects.length + 1} /Root ${root} 0 R${password ? ` /Encrypt ${objects.length} 0 R /ID [<${id}> <${id}>]` : ''} >>\nstartxref\n${at}\n%%EOF\n`))
      return Buffer.concat(parts)
    }
    // The flat of `ocr` and `picture`, 10 mm a dot: 7 by 4 metres outside, walls 200 thick.
    const outer = [
      [150, 200, 250, 220], [410, 200, 600, 220], [740, 200, 850, 220],
      [150, 580, 300, 600], [390, 580, 650, 600], [740, 580, 850, 600],
      [150, 200, 170, 600], [830, 200, 850, 600],
    ]
    /** The flat drawn on a canvas in the page, as the bytes of a picture of the given type. */
    const drawn = (type, { walls, words }) =>
      page.evaluate(
        async ({ type, walls, words }) => {
          const canvas = document.createElement('canvas')
          canvas.width = 1000
          canvas.height = 800
          const context = canvas.getContext('2d')
          context.fillStyle = '#fff'
          context.fillRect(0, 0, 1000, 800)
          context.fillStyle = '#111'
          for (const [x0, y0, x1, y1] of walls) context.fillRect(x0, y0, x1 - x0, y1 - y0)
          context.font = '600 26px Arial, Helvetica, sans-serif'
          context.textAlign = 'center'
          for (const [text, x, y] of words) context.fillText(text, x, y)
          const blob = await new Promise((done) => canvas.toBlob(done, type, 0.95))
          return [...new Uint8Array(await blob.arrayBuffer())]
        },
        { type, walls, words },
      )
    const read = () =>
      page.waitForFunction(() => /\d/.test(document.querySelector('[data-testid=plan-found]')?.textContent ?? '') && !/正在读/.test(document.querySelector('[data-testid=plan-status]')?.textContent ?? ''), null, { timeout: 90_000 })
    const length = (wall) => Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1])
    /** Asks again until the answer is as wanted, or the time is up; the last answer either way. */
    const until = async (ask, wanted, seconds = 30) => {
      let answer = await ask()
      for (let i = 0; i < seconds * 2 && !wanted(answer); i++) {
        await sleep(500)
        answer = await ask()
      }
      return answer
    }
    /** "Generate walls", again if the click came as the print's reading changed the dialog under it. */
    const build = async () => {
      for (let i = 0; i < 3 && (await page.locator('[data-testid=plan-picture]').count()) > 0; i++) {
        await page.locator('button', { hasText: '生成墙' }).click()
        await page.waitForSelector('[data-testid=plan-picture]', { state: 'detached', timeout: 15_000 }).catch(() => {})
      }
    }
    const stored = async (id) => Object.values((await savedScene(page, id)).graph?.nodes ?? {})
    const picks = () => page.evaluate(() => fetch('/api/kitchen/picks', { cache: 'no-store' }).then((response) => response.json()))

    const id = await newDrawing(page, base)
    const sent = []
    page.on('request', (request) => {
      if (request.method() !== 'POST') return
      const body = request.postDataBuffer()
      sent.push({ url: request.url(), type: request.headers()['content-type'] ?? '', pdf: body?.subarray(0, 5).toString('latin1') === '%PDF-', bytes: body?.length ?? 0 })
    })
    const fetched = []
    page.on('request', (request) => fetched.push(request.url()))
    check('the PDF reader is not loaded with the editor', (await page.evaluate(() => typeof window.pdfjsLib)) === 'undefined' && !fetched.some((url) => url.includes('/decoders/pdfjs/')))
    await housePanel(page)
    const problem = async (name, buffer) => {
      await page.locator('[data-testid=plan-file]').setInputFiles({ name, mimeType: 'application/pdf', buffer })
      await page.waitForSelector('[data-testid=plan-pdf-problem]', { timeout: 60_000 })
      return page.locator('[data-testid=plan-pdf-problem]').innerText()
    }
    const broken = await problem('broken.pdf', Buffer.from(`%PDF-1.7\n${'1 0 obj << /Type /Catalog '.repeat(20)}`))
    check('a PDF that cannot be read says so in a sentence', broken.includes('打不开'), broken)
    const locked = await problem('locked.pdf', pdfFile([{ width: 595, height: 842, content: '0 0 m 100 100 l S' }], { password: true }))
    check('a PDF that asks for a password says so', locked.includes('密码'), locked)

    const labels = await drawn('image/jpeg', { walls: [], words: [['Кухня', 335, 385], ['11,9', 335, 422], ['Спальня', 665, 385], ['11,8', 665, 422]] })
    const shapes = outer.map(([x0, y0, x1, y1]) => `${x0} ${800 - y1} ${x1 - x0} ${y1 - y0} re`).join('\n')
    const two = pdfFile([
      { width: 595, height: 842, content: 'BT /F1 24 Tf 60 770 Td (Residential complex: floor plans) Tj ET\n1 w 40 40 515 762 re S' },
      { width: 1000, height: 800, content: `q 1000 0 0 800 0 0 cm /Im1 Do Q\n0.07 g\n${shapes}\nf`, images: [{ name: 'Im1', width: 1000, height: 800, jpeg: Buffer.from(labels) }] },
    ])
    await page.locator('[data-testid=plan-file]').setInputFiles({ name: 'flat.pdf', mimeType: 'application/pdf', buffer: two })
    await page.waitForSelector('[data-pdf-page="2"] img', { timeout: 60_000 })
    check('the problem of the last PDF is gone', (await page.locator('[data-testid=plan-pdf-problem]').count()) === 0)
    const status = await page.locator('[data-testid=pdf-status]').innerText()
    check('a PDF of two pages asks which, with a picture of each', status.includes('2 页') && (await page.locator('[data-pdf-page]').count()) === 2, status)
    check('pdf.js and its worker come from the app itself', fetched.some((url) => url.startsWith(`${base}/decoders/pdfjs/pdf.worker.min.mjs`)) && !fetched.some((url) => /pdf\.worker/.test(url) && !url.startsWith(base)))
    await page.screenshot({ path: join(OUT, 'plans-pages.png') })
    await page.locator('[data-pdf-page="2"]').click()
    await page.waitForSelector('[data-testid=plan-picture]', { timeout: 30_000 })
    await read()
    const printed = await page.locator('[data-testid=plan-status]').innerText()
    check('page 2 is read like a picture: two rooms by their print, the size from their areas', printed.includes('2 个房间'), printed)
    const found = await page.locator('[data-testid=plan-found]').innerText()
    check('with four walls, two doors, two windows, and a wall added', (found.match(/\d+/g) ?? []).join() === '4,2,2,1', found)
    await page.screenshot({ path: join(OUT, 'plans-pdf-read.png') })
    await build()
    const nodes = await until(() => stored(id), (all) => all.filter((node) => node.type === 'zone').length >= 2)
    const walls = nodes.filter((node) => node.type === 'wall')
    const long = Math.max(...walls.map(length))
    check('the walls stand at the size the printed areas give', walls.length === 5 && Math.abs(long / 6.8 - 1) < 0.1, [walls.length, long])
    const rooms = nodes.filter((node) => node.type === 'zone').map((zone) => zone.name).sort()
    check('and the rooms are called what the print says', rooms.join() === ['卧室', '厨房'].sort().join(), rooms)
    const guide = nodes.find((node) => node.type === 'guide')
    check('the plan under them is named after the file and its page', guide?.name === 'flat.pdf · 2', guide?.name)
    const uploads = sent.filter((request) => request.url.includes('/api/kitchen/plans'))
    check('only a JPEG of the page went to the server, never the PDF', uploads.length === 1 && uploads[0].type === 'image/jpeg' && !sent.some((request) => request.pdf), sent)

    // A WEBP picture, scaled by a known length.
    const webpId = await newDrawing(page, base)
    const webp = Buffer.from(await drawn('image/webp', { walls: [...outer, [500, 220, 503, 580]], words: [] }))
    check('the browser made a WEBP', webp.subarray(0, 4).toString() === 'RIFF' && webp.subarray(8, 12).toString() === 'WEBP')
    await housePanel(page)
    await page.locator('[data-testid=plan-file]').setInputFiles({ name: 'flat.webp', mimeType: 'image/webp', buffer: webp })
    await page.waitForSelector('[data-testid=plan-picture]', { timeout: 20_000 })
    const box = await page.locator('[data-testid=plan-picture]').boundingBox()
    const on = (x, y) => [box.x + (x / 1000) * box.width, box.y + (y / 800) * box.height]
    await page.mouse.click(...on(150, 640))
    await page.mouse.click(...on(850, 640))
    await page.locator('[data-testid=plan-length]').fill('7000')
    await read()
    const webpFound = await page.locator('[data-testid=plan-found]').innerText()
    check('a WEBP is read like any picture: five walls, two doors, two windows', (webpFound.match(/\d+/g) ?? []).join() === '5,2,2', webpFound)
    await build()
    const flat = await until(() => stored(webpId), (all) => all.filter((node) => node.type === 'zone').length >= 2)
    check('and built: five walls and the two rooms', flat.filter((node) => node.type === 'wall').length === 5 && flat.filter((node) => node.type === 'zone').length === 2, flat.map((node) => node.type))

    // The library: a star, the recent ones, and a favourite placed like any piece.
    const favourite = 'ks-armchair'
    const other = 'ks-coffee-table'
    await page.evaluate((id) => fetch('/api/kitchen/picks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ favorite: id, on: false }) }), favourite)
    await page.locator('[data-surface=icon-rail] button', { hasText: '物品' }).click()
    await page.waitForSelector(`[data-pick-star="${other}"]`, { timeout: 20_000 })
    check('every piece in the library has a star', (await page.locator('[data-pick-star]').count()) >= 20)
    await page.locator(`[data-pick-star="${favourite}"]`).click()
    check('a click stars it', (await page.locator(`[data-pick-star="${favourite}"]`).getAttribute('aria-pressed')) === 'true')
    const kept = await until(picks, (answer) => answer.favorites?.[0] === favourite, 10)
    check('and the server keeps it for this person', kept.favorites?.[0] === favourite, kept)
    await page.waitForFunction(() => typeof window.__ksNodes === 'function', null, { timeout: 30_000 })
    const pieces = (asset) => page.evaluate((asset) => Object.values(window.__ksNodes()).filter((node) => node.type === 'item' && node.asset?.id === asset && !node.metadata?.isTransient).length, asset)
    /** On the screen, the middle of the left room: halfway between its outer wall and the thin one. */
    const leftRoom = () =>
      page.evaluate(() => {
        const walls = Object.values(window.__ksNodes()).filter((node) => node.type === 'wall')
        const upright = walls.filter((wall) => Math.abs(wall.start[0] - wall.end[0]) < 1e-6)
        const outer = upright.filter((wall) => wall.thickness > 0.15).sort((a, b) => a.start[0] - b.start[0])[0]
        const thin = upright.find((wall) => wall.thickness < 0.15)
        const [a, b] = [window.__ksScreen(outer.id), window.__ksScreen(thin.id)]
        return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      })
    /** Arms a tile and puts the piece down in the left room, where the guide says it may go. */
    const place = async (tile) => {
      await tile.click()
      await sleep(500)
      const [x, y] = await leftRoom()
      let at = [x, y]
      for (const dy of [0, 30, 60, 90, -30]) {
        at = [x, y + dy]
        for (let i = 5; i >= 0; i--) {
          await page.mouse.move(at[0] + i * 6, at[1] + i * 3)
          await sleep(80)
        }
        await sleep(250)
        const verdict = await page.evaluate(() => window.__ksGuide()?.verdict?.placeable)
        if (verdict !== false) break
      }
      await page.mouse.click(...at)
      await sleep(1200)
      await page.keyboard.press('Escape')
      await sleep(500)
    }
    // The tile is the button beside its star.
    await place(page.locator(`div:has(> [data-pick-star="${other}"]) > button:first-child`))
    check('a piece from the library is put in the room', (await pieces(other)) === 1, await pieces(other))
    await page.locator('[data-testid=pick-view-recent]').click()
    await page.waitForSelector(`[data-pick-tile="${other}"]`, { timeout: 10_000 }).catch(() => {})
    const recent = await page.locator('[data-pick-tile]').evaluateAll((tiles) => tiles.map((tile) => tile.dataset.pickTile))
    check('and is first among the recent ones', recent[0] === other, recent)
    await page.locator('[data-testid=pick-view-favorites]').click()
    await page.waitForSelector(`[data-pick-tile="${favourite}"]`, { timeout: 10_000 }).catch(() => {})
    check('the starred piece is among the favourites', (await page.locator(`[data-pick-tile="${favourite}"]`).count()) === 1)
    await page.screenshot({ path: join(OUT, 'plans-favourites.png') })
    await place(page.locator(`[data-pick-tile="${favourite}"]`))
    check('and a click there arms it to be put in the room like any piece', (await pieces(favourite)) === 1, await pieces(favourite))
    const after = await until(picks, (answer) => answer.recent?.[0] === favourite, 10)
    check('both are now the recent ones, the last placed first', after.recent?.[0] === favourite && after.recent?.[1] === other, after.recent)
    await page.locator(`[data-pick-star="${favourite}"]`).click()
    await page.waitForSelector('[data-testid=picks-empty]', { timeout: 5000 }).catch(() => {})
    check('unstarred, it leaves the favourites', (await page.locator('[data-testid=picks-empty]').count()) === 1)
  },

  /**
   * The public page on the server with accounts: someone with no account sees what the product is
   * in their language, asks for a trial as a designer on their own, the administrator opens a shop
   * for them and sends the link, and they set a password and land in their own new shop.
   */
  async landing({ check, browser }, base0) {
    const { base, admin } = await accounts(browser)
    const visitor = await person(browser, { locale: 'ru-RU' })
    const { page } = visitor
    await page.goto(base, { waitUntil: 'networkidle' })
    check('a visitor with no account stays at / and sees the public page', new URL(page.url()).pathname === '/' && (await page.locator('[data-testid=landing-hero]').count()) === 1, page.url())
    check('in Russian, the browser\'s language', (await page.locator('h1').innerText()).startsWith('Программа для салонов'))
    const free = await page.locator('[data-testid=landing-free]').innerText()
    check('it says shops and designers use it free, and what is free', /бесплатно/.test(free) && /проектирование/.test(free) && /заказы поставщикам/.test(free), free)
    const words = await page.locator('body').innerText()
    check('and promises no trial with days, and nothing free "for ever"', !/пробн|30 дней|навсегда/i.test(words), words.match(/.{30}(пробн|30 дней|навсегда).{20}/i)?.[0])
    check('the main button asks to be connected, not to try', (await page.locator('[data-testid=landing-hero] a[href="#trial"]').innerText()) === 'Подключиться бесплатно')
    const meta = await page.evaluate(() => ({
      title: document.title,
      description: document.querySelector('meta[name=description]')?.content ?? '',
      image: document.querySelector('meta[property="og:image"]')?.content ?? '',
    }))
    check('it has a title, a description and a picture to share', meta.title.length > 10 && meta.description.length > 50 && /\/landing\/og\.jpg$/.test(meta.image), meta)
    const shots = await page.locator('main figure img').evaluateAll(async (images) => {
      for (const image of images) {
        image.loading = 'eager'
        if (!image.complete) await new Promise((done) => { image.onload = done; image.onerror = done })
      }
      return images.map((image) => image.naturalWidth)
    })
    check('six pictures of the product, all of them there', shots.length === 6 && shots.every((width) => width > 300), shots)
    const doors = await page.locator('[data-door] a').evaluateAll((links) => links.map((link) => link.getAttribute('href')))
    check('three doors: a shop asks, a designer asks, a supplier or a crew joins', JSON.stringify(doors) === JSON.stringify(['#trial', '?kind=designer#trial', '/partners?kind=supplier', '/partners?kind=crew']), doors)
    const accent = await page.locator('[data-testid=landing-hero] a[href="#trial"]').evaluate((a) => getComputedStyle(a).backgroundColor)
    check('the main button is champagne, not green', accent === 'rgb(217, 192, 141)', accent)
    check('the terms and the privacy note are linked', (await page.locator('footer a[href="/terms"]').count()) === 1 && (await page.locator('footer a[href="/privacy"]').count()) === 1)
    check('no WhatsApp button when no number is set', (await page.locator('[data-testid=landing-whatsapp]').count()) === 0)
    await page.locator('header select').selectOption('kk')
    await page.waitForFunction(() => document.querySelector('h1')?.textContent?.includes('салондарға'), null, { timeout: 15_000 }).catch(() => {})
    check('the language can be changed', (await page.locator('h1').innerText()).includes('салондарға'))
    await page.locator('header select').selectOption('ru')
    await page.waitForFunction(() => document.querySelector('h1')?.textContent?.startsWith('Программа'), null, { timeout: 15_000 }).catch(() => {})
    await page.locator('[data-door=designer] a').click()
    await page.waitForFunction(() => document.querySelector('[data-testid=trial-form] input[value=designer]')?.checked, null, { timeout: 10_000 }).catch(() => {})
    check('the designers door opens the form for a designer', await page.locator('[data-testid=trial-form] input[value=designer]').isChecked())
    await page.goto(`${base}/partners?kind=supplier`, { waitUntil: 'networkidle' })
    check('the supplier door opens the form for a supplier', await page.locator('[data-testid=join-form] input[type=radio]').nth(1).isChecked())

    // On a phone: nothing wider than the screen, the form reachable.
    const phone = await person(browser, { locale: 'ru-RU', viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
    await phone.page.goto(base, { waitUntil: 'networkidle' })
    const wide = await phone.page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])
    check('on a phone nothing is wider than the screen', wide[0] <= wide[1], wide)
    await phone.page.locator('a[href="#trial"]').first().click()
    await sleep(800)
    check('and the trial form is a tap away', await phone.page.locator('[data-testid=trial-form]').isVisible())
    const name = `Студия Тест ${Date.now() % 100000}`
    const form = phone.page.locator('[data-testid=trial-form]')
    await form.locator('input[name=kind][value=designer]').check({ force: true })
    await form.locator('input[name=name]').fill(name)
    await form.locator('input[name=contact]').fill('Айгерим')
    await form.locator('input[name=phone]').fill('12-34')
    await form.locator('input[name=city]').fill('Астана')
    await form.locator('button[type=submit]').click()
    check('a phone too short is caught before anything is sent', await phone.page.locator('[data-testid=trial-form] [role=alert]').isVisible())
    await form.locator('input[name=phone]').fill('+7 (701) 555-44-33')
    await form.locator('button[type=submit]').click()
    await phone.page.waitForSelector('[data-testid=trial-sent]', { timeout: 15_000 }).catch(() => {})
    check('the request is sent and the person told what happens next', (await phone.page.locator('[data-testid=trial-sent]').count()) === 1)
    await phone.page.screenshot({ path: join(OUT, 'landing-phone.png'), fullPage: true })
    await phone.context.close()

    // The administrator opens the shop and sends the link.
    const desk = await person(browser, { state: admin })
    await desk.page.goto(`${base}/admin`, { waitUntil: 'networkidle' })
    const card = desk.page.locator(`[data-trial="${name}"]`)
    check('the administrator sees the request, as a designer, with whom to call', (await card.count()) === 1 && (await card.innerText()).includes('独立设计师') && (await card.innerText()).includes('+7 (701) 555-44-33'))
    check('the login offered is the phone\'s digits', (await card.locator('input').inputValue()) === '77015554433')
    await card.locator('[data-testid=trial-invite]').click()
    await desk.page.waitForSelector('[data-testid=trial-url]', { timeout: 15_000 }).catch(() => {})
    const link = (await desk.page.locator('[data-testid=trial-url]').count()) === 1 ? await desk.page.locator('[data-testid=trial-url]').innerText() : ''
    check('one click opens the shop and gives the invitation link', /\/join\/[\w-]{32}$/.test(link), link)
    const whatsapp = await desk.page.locator('[data-testid=trial-whatsapp]').getAttribute('href').catch(() => '')
    check('and WhatsApp opens on the person\'s phone with the link in Russian', whatsapp?.startsWith('https://wa.me/77015554433?text=') && decodeURIComponent(whatsapp).includes(link) && decodeURIComponent(whatsapp).includes('Здравствуйте, Айгерим'), whatsapp)

    // The person opens the link, sets a password and is in their own shop.
    const owner = await person(browser, { locale: 'ru-RU' })
    await acceptInvite(owner.page, `${base}${new URL(link).pathname}`, 'Айгерим')
    check('the new owner lands on the desk of the new shop', new URL(owner.page.url()).pathname === '/' && (await owner.page.locator('[data-testid=quick-start]').count()) === 1, owner.page.url())
    check('with no end date and no notice about one', (await owner.page.locator('[data-testid=trial-notice]').count()) === 0)
    await desk.page.reload({ waitUntil: 'networkidle' })
    check('the request now says the shop is open', (await desk.page.locator(`[data-trial="${name}"]`).getAttribute('data-status')) === 'invited')
    const listed = (await desk.page.locator('body').innerText()).split(name).length - 1
    check('and the shop, of the name asked for, is in the list of shops', listed >= 1, listed)
    for (const one of [visitor, desk, owner]) {
      check('no page reported an error', one.problems.length === 0, one.problems)
      await one.context.close()
    }
    void base0
  },

  /**
   * A supplier's way through, as real people in their own windows on the server with accounts:
   * asks to join, is let in, signs in, puts up a tile with its photo; a shop sees it in its
   * materials, lays it on a floor, makes the purchase orders and sends the supplier its own; the
   * supplier confirms it on the desk and the shop sees it confirmed.
   */
  async supplierLine({ check, browser }) {
    const { base, admin } = await accounts(browser)
    const stamp = Date.now() % 100000
    const name = `Плитка Тест ${stamp}`
    const supplier = await joinedPartner(browser, base, admin, 'supplier', name, check)
    check('the supplier lands on its own desk', new URL(supplier.page.url()).pathname === '/partner', supplier.page.url())
    const tile = `Керамогранит ${stamp}`
    await supplier.page.getByRole('button', { name: '添加产品' }).click()
    const form = supplier.page.locator('[data-testid=product-form]')
    await form.locator('input').first().fill(tile)
    await form.locator('input[inputmode=numeric]').nth(2).fill('7500')
    await form.locator('input[type=file]').setInputFiles({ name: 'tile.png', mimeType: 'image/png', buffer: await squarePng(supplier.page, '#8a5a3c') })
    await supplier.page.waitForSelector('[data-testid=photo-chosen]', { timeout: 15_000 })
    await form.locator('button[type=submit]').click()
    await supplier.page.waitForSelector(`[data-product="${tile}"] img`, { timeout: 30_000 }).catch(() => {})
    check('a product is put up with its photo', (await supplier.page.locator(`[data-product="${tile}"] img`).count()) === 1)

    const owner = await newShopOwner(browser, base, admin, `Салон ${stamp}`)
    await owner.page.goto(`${base}/materials`, { waitUntil: 'networkidle' })
    // The third tab: the suppliers' products.
    await owner.page.locator('[role=tablist] [role=tab]').nth(2).click()
    await owner.page.waitForSelector(`[data-testid=supplier-catalog] [data-product="${tile}"]`, { timeout: 20_000 }).catch(() => {})
    check("the shop sees the supplier's product in its materials", (await owner.page.locator(`[data-testid=supplier-catalog] [data-product="${tile}"]`).count()) === 1)
    const id = await quickProject(owner.page, base)
    await owner.page.locator('[data-surface=icon-rail] button', { hasText: '户型' }).click()
    await owner.page.waitForSelector('[data-testid=surface-picker]', { timeout: 15_000 })
    await owner.page.locator('[data-surface-tab=suppliers]').click()
    await owner.page.locator(`[data-surface-product="${tile}"]`).click()
    const box = await owner.page.locator('canvas').first().boundingBox()
    const at = [box.x + box.width * 0.38, box.y + box.height * 0.305]
    await owner.page.mouse.move(...at)
    await sleep(500)
    await owner.page.mouse.click(...at)
    await sleep(1200)
    await owner.page.getByRole('button', { name: '铺好了' }).click()
    await sleep(4500)
    const product = await owner.page.evaluate((tile) => fetch('/api/market/catalog').then((r) => r.json()).then((all) => (all.products ?? all).find((p) => p.name === tile)), tile)
    const floors = Object.values((await savedScene(owner.page, id)).graph.nodes).filter((node) => node.type === 'zone').map((node) => node.floor?.finish)
    check("a floor is laid with the supplier's tile", !!product && floors.includes(`library:market-${product.id}`), [product?.id, floors])
    await quotePanel(owner.page, 'price')
    await owner.page.locator('label', { hasText: '含装修施工' }).click()
    await sleep(1500)
    await quotePanel(owner.page, 'customer')
    const make = owner.page.locator('[data-testid=po-make]')
    await make.scrollIntoViewIfNeeded()
    await owner.page.waitForFunction(() => !document.querySelector('[data-testid=po-make]')?.disabled, null, { timeout: 20_000 })
    await make.click()
    await owner.page.waitForSelector('[data-testid=po-order]', { timeout: 20_000 })
    const order = owner.page.locator('[data-testid=po-order][data-category=surfaces]')
    check("the tile is on an order of its own, made out to that supplier", (await order.count()) === 1 && (await order.innerText()).includes(name), await owner.page.locator('[data-testid=po-order]').allInnerTexts())
    await order.locator('[data-move=sent]').click()
    await owner.page.waitForFunction(() => document.querySelector('[data-testid=po-order][data-category=surfaces]')?.dataset.status === 'sent', null, { timeout: 20_000 }).catch(() => {})
    const made = await owner.page.evaluate((id) => fetch(`/api/kitchen/purchases/${id}`).then((r) => r.json()), id)
    const number = made.orders.find((o) => o.category === 'surfaces')?.number
    // The site tells nobody: the shop is offered a WhatsApp message to the supplier, in Russian.
    const toSupplier = order.locator('[data-testid=tell-whatsapp]')
    const wa = new URL((await toSupplier.getAttribute('href').catch(() => null)) ?? 'https://x/')
    const waText = wa.searchParams.get('text') ?? ''
    check('the shop can tell the supplier on WhatsApp, written for it', wa.origin === 'https://wa.me' && wa.pathname === '/77015550011' && waText.includes(`отправил вам заказ ${number}`) && /\/po\/[\w-]{22}/.test(waText), [wa.href.slice(0, 60), waText])
    // The shop goes on with other work; the project's orders are not on its screen.
    await owner.page.goto(`${base}/orders`, { waitUntil: 'networkidle' })

    await supplier.page.reload({ waitUntil: 'networkidle' })
    const mine = supplier.page.locator(`[data-testid=supplier-orders] [data-number="${number}"]`)
    await mine.waitFor({ timeout: 20_000 }).catch(() => {})
    check('the supplier sees the order on its desk', (await mine.count()) === 1 && (await mine.getAttribute('data-status')) === 'sent', number)
    await supplier.page.waitForFunction(() => /^\(1\) /.test(document.title), null, { timeout: 15_000 }).catch(() => {})
    check('marked new, with the count on the desk and in the tab', (await mine.getAttribute('data-fresh')) === '1' && (await mine.locator('[data-testid=fresh]').count()) === 1 && (await supplier.page.locator('[data-testid=desk-fresh]').count()) === 1 && /^\(1\) /.test(await supplier.page.title()), await supplier.page.title())
    check('and which shop it is from, though the shop has not filled in its company name', (await mine.locator('summary').innerText()).includes(`Салон ${stamp}`), await mine.locator('summary').innerText())
    const seen = (await supplier.page.locator('body').innerText()).replace(/ /g, ' ')
    check("with no project name and no customer's price", !seen.includes((await savedScene(owner.page, id)).name))
    await mine.locator('summary').click()
    await supplier.page.waitForFunction(() => !/^\(\d+\) /.test(document.title), null, { timeout: 15_000 }).catch(() => {})
    check('opening it clears the count', !/^\(\d+\) /.test(await supplier.page.title()) && (await supplier.page.locator('[data-testid=desk-fresh]').count()) === 0, await supplier.page.title())
    await mine.locator('input').fill('Привезём в среду')
    await mine.locator('[data-testid=supplier-confirm]').click()
    await supplier.page.waitForFunction((n) => document.querySelector(`[data-number="${n}"]`)?.dataset.status === 'confirmed', number, { timeout: 20_000 }).catch(() => {})
    check('and confirms it', (await mine.getAttribute('data-status')) === 'confirmed')
    // The new shop has no phone yet: the supplier can only copy the message.
    const toShop = mine.locator('[data-testid=tell]')
    const shopText = (await toShop.locator('[data-testid=tell-copy]').getAttribute('data-text').catch(() => null)) ?? ''
    check('the supplier is offered a message for the shop, to copy since the shop gave no phone', (await toShop.locator('[data-testid=tell-whatsapp]').count()) === 0 && shopText.includes(`подтвердил заказ ${number}`) && shopText.includes('Привезём в среду') && shopText.includes(`${base}/orders`), shopText)
    // Elsewhere in the shop: the orders board says something happened, and where.
    await owner.page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await owner.page.waitForSelector('[data-testid=nav-count-orders]', { timeout: 15_000 }).catch(() => {})
    const board = owner.page.locator('[data-testid=purchase-progress]')
    check('the shop is told on the board: a count on Orders, the tab, and the project marked new', (await owner.page.locator('[data-testid=nav-count-orders]').first().innerText().catch(() => '')) === '1' && /^\(1\) /.test(await owner.page.title()) && (await board.locator('[data-testid=fresh]').count()) === 1, await owner.page.title())
    await board.first().click()
    await owner.page.waitForSelector('[data-testid=po-order] [data-testid=fresh]', { timeout: 60_000 }).catch(() => {})
    check('the mark leads to the orders, opened, with the confirmed one marked new', (await owner.page.locator('[data-testid=po-order][data-category=surfaces] [data-testid=fresh]').count()) === 1)
    check('the shop sees it confirmed', (await order.getAttribute('data-status')) === 'confirmed')
    await sleep(1500)
    const left = await owner.page.evaluate(() => fetch('/api/inbox').then((r) => r.json()))
    check('and having seen it, there is nothing new left', left.count === 0, left)
    await supplier.page.screenshot({ path: join(OUT, 'line-supplier.png'), fullPage: true })
    for (const one of [supplier, owner]) {
      check('no page reported an error', one.problems.length === 0, one.problems)
      await one.context.close()
    }
  },

  /**
   * A crew's way through: asks to join, is let in, fills in its profile; a shop's customer opens
   * the proposal link, picks the crew and names a price, the crew answers with its own, the
   * customer agrees and rates. Once agreed the crew reads the job's drawings and quantities, and
   * nothing of the shop's prices.
   */
  async crewLine({ check, browser }) {
    const { base, admin } = await accounts(browser)
    const stamp = Date.now() % 100000
    const name = `Бригада Тест ${stamp}`
    const crew = await joinedPartner(browser, base, admin, 'crew', name, check)
    check('the crew lands on its own desk', new URL(crew.page.url()).pathname === '/partner', crew.page.url())
    const profile = crew.page.locator('form:has(textarea)').last()
    await profile.locator('textarea').fill('Монтаж кухонь, плитка. Опыт 10 лет.')
    await profile.locator('button[type=submit]').click()
    await crew.page.waitForSelector('text=已保存', { timeout: 10_000 }).catch(() => {})
    check('the crew fills in its profile', (await crew.page.locator('text=已保存').count()) === 1)

    const owner = await newShopOwner(browser, base, admin, `Салон ${stamp}`)
    const id = await quickProject(owner.page, base)
    const link = await proposalLink(owner.page, id)
    check('the shop sends the customer a link', /\/p\/[\w-]+$/.test(link ?? ''), link)
    const customer = await person(browser, { locale: 'zh-CN', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    await customer.page.goto(`${base}${new URL(link).pathname}`, { waitUntil: 'networkidle' })
    const card = customer.page.locator(`[data-crew="${name}"]`)
    await card.waitFor({ timeout: 20_000 }).catch(() => {})
    check("the customer's page carries the shop's name", (await customer.page.locator('body').innerText()).includes(`Салон ${stamp}`))
    check('the customer sees the crew on the proposal, with its profile', (await card.count()) === 1 && (await card.innerText()).includes('Опыт 10 лет'))
    await card.getByRole('button', { name: '联系' }).click()
    await card.locator('textarea').fill('Здравствуйте, нужна установка кухни')
    await card.locator('input[type=number]').fill('250000')
    await card.locator('input[type=tel]').fill('+7 701 999 88 77')
    await card.locator('button[type=submit]').click()
    await customer.page.waitForSelector(`[data-crew="${name}"] [data-testid=kp-thread]`, { timeout: 15_000 }).catch(() => {})
    check('the customer writes with a price', (await card.locator('[data-testid=kp-thread] li').count()) === 1)
    const waOf = async (where) => {
      const href = (await where.locator('[data-testid=tell-whatsapp]').getAttribute('href').catch(() => null)) ?? 'https://x/'
      const url = new URL(href)
      return { to: url.origin === 'https://wa.me' ? url.pathname.slice(1) : '', text: url.searchParams.get('text') ?? '' }
    }
    const toCrew = await waOf(card)
    check('the customer can tell the crew on WhatsApp, with the way to its desk', toCrew.to === '77015550011' && toCrew.text.includes('написал вам') && toCrew.text.includes(`${base}/partner`), toCrew)

    await crew.page.reload({ waitUntil: 'networkidle' })
    const deal = crew.page.locator('[data-deal]').first()
    await deal.waitFor({ timeout: 15_000 }).catch(() => {})
    check('the crew sees the request, with the phone', (await deal.count()) === 1 && (await deal.innerText()).includes('+7 701 999 88 77'))
    await crew.page.waitForFunction(() => /^\(1\) /.test(document.title), null, { timeout: 5_000 }).catch(() => {})
    check('marked new, and counted in the tab', (await deal.getAttribute('data-fresh')) === '1' && (await deal.locator('[data-testid=fresh]').count()) === 1 && /^\(1\) /.test(await crew.page.title()), await crew.page.title())
    await crew.page.waitForFunction(() => !/^\(\d+\) /.test(document.title), null, { timeout: 15_000 }).catch(() => {})
    check('once it has been on screen the count clears, the mark stays for this visit', !/^\(\d+\) /.test(await crew.page.title()) && (await deal.locator('[data-testid=fresh]').count()) === 1, await crew.page.title())
    await deal.locator('input').first().fill('Можем за 280 000, с вывозом мусора')
    await deal.locator('input[type=number]').fill('280000')
    await deal.locator('button[type=submit]').click()
    await sleep(1500)
    const toCustomer = await waOf(deal)
    check('the crew can tell the customer on WhatsApp that it answered', toCustomer.to === '77019998877' && toCustomer.text.includes('ответила вам') && toCustomer.text.includes(`Салон ${stamp}`), toCustomer)
    await customer.page.evaluate(() => window.dispatchEvent(new Event('focus')))
    const agree = card.getByRole('button', { name: /同意/ })
    await agree.waitFor({ timeout: 15_000 }).catch(() => {})
    check("the customer can agree to the crew's price", (await agree.count()) === 1 && (await agree.innerText()).includes('280'), await card.innerText())
    await agree.click()
    await customer.page.waitForSelector('[data-testid=kp-agreed]', { timeout: 15_000 }).catch(() => {})
    check('and they have a deal', (await customer.page.locator('[data-testid=kp-agreed]').count()) === 1)
    const agreedWord = await waOf(card)
    check('the customer can tell the crew it took the price', agreedWord.to === '77015550011' && agreedWord.text.includes('согласился на 280'), agreedWord)
    await card.getByRole('button', { name: '5 / 5' }).click()
    await card.locator('textarea').fill('Всё сделали в срок')
    await card.locator('button[type=submit]').click()
    await customer.page.waitForSelector('[data-testid=kp-rated]', { timeout: 15_000 }).catch(() => {})
    check('the customer rates the crew', (await customer.page.locator('[data-testid=kp-rated]').count()) === 1)

    await crew.page.reload({ waitUntil: 'networkidle' })
    check('the crew sees the deal and its rating', (await crew.page.locator('[data-testid=deal-agreed]').count()) === 1 && (await crew.page.locator('[data-testid=deal-agreed]').innerText()).includes('Всё сделали в срок'))
    const drawings = crew.page.locator('[data-testid=deal-drawings]')
    check('once agreed, the crew has a way to the drawings', (await drawings.count()) === 1)
    await drawings.click()
    await crew.page.waitForSelector('[data-testid=crew-job-works] [data-work]', { timeout: 30_000 }).catch(() => {})
    const works = await crew.page.locator('[data-testid=crew-job-works] [data-work]').evaluateAll((rows) => rows.map((row) => row.dataset.work))
    check('the quantities of work are there', works.length >= 4, works)
    check('under the name of the shop the job is for', (await crew.page.locator('.kd-stamp').first().innerText()).includes(`Салон ${stamp}`))
    const sheets = await crew.page.locator('[data-drawing]').evaluateAll((pages) => pages.map((page) => page.dataset.drawing))
    check('with the site drawings: sizes, ceiling, electrics, wiring, water', sheets.length >= 4 && (await crew.page.locator('[data-drawing] svg').count()) >= 4, sheets)
    const text = (await crew.page.locator('body').innerText()).replace(/ /g, ' ')
    check("and no money at all: none of the shop's prices or costs", !/₸|\d \d{3} ₸/.test(text), text.match(/.{20}₸.{5}/)?.[0])
    await crew.page.screenshot({ path: join(OUT, 'line-crew-job.png'), fullPage: true })
    const [file] = await Promise.all([crew.page.waitForEvent('download', { timeout: 20_000 }), crew.page.locator('[data-testid=crew-job-dxf]').click()])
    check('and the site drawing as a CAD file', /\.dxf$/.test(file.suggestedFilename()), file.suggestedFilename())
    await crew.page.goto(`${base}/partner/job/AAAAAAAAAAAA`, { waitUntil: 'networkidle' })
    check('a made-up job leads nowhere', (await crew.page.locator('[data-testid=crew-job]').count()) === 0)
    for (const one of [crew, owner, customer]) {
      check('no page reported an error', one.problems.length === 0, one.problems)
      await one.context.close()
    }
  },

  /**
   * A designer in a shop: the owner adds them to the team and sends the account, they sign in,
   * make a flat and send it to a customer; the owner sees their project. They see the purchase
   * orders but no purchase prices, and cannot open what is the owner's.
   */
  async designerLine({ check, browser }) {
    const { base, admin } = await accounts(browser)
    const stamp = Date.now() % 100000
    const owner = await newShopOwner(browser, base, admin, `Салон ${stamp}`)
    await owner.page.goto(`${base}/team`, { waitUntil: 'networkidle' })
    const add = owner.page.locator('form:has(select[name=role])').first()
    await add.locator('input[name=login]').fill(`designer${stamp}`)
    await add.locator('select[name=role]').selectOption('staff')
    await add.locator('button[type=submit]').click()
    const account = await madeAccount(owner.page)
    check('the owner adds a designer and gets the account to send', account.login === `designer${stamp}` && account.password.length >= 10, account.login)
    const whatsapp = await owner.page.locator('[data-testid=new-account] a[href^="https://wa.me/"]').getAttribute('href')
    check('with the login, the password and the address in one WhatsApp message, saying it is changed at the first sign-in', decodeURIComponent(whatsapp ?? '').includes(account.password) && decodeURIComponent(whatsapp ?? '').includes('/login') && decodeURIComponent(whatsapp ?? '').includes('第一次登录'))

    const designer = await person(browser)
    await designer.page.goto(`${base}/login`, { waitUntil: 'networkidle' })
    await designer.page.locator('input[name=email]').fill(account.login)
    await designer.page.locator('input[name=password]').fill(account.password)
    await Promise.all([designer.page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30_000 }), designer.page.locator('form button[type=submit]').click()])
    check('the designer is first sent to choose a password of their own', new URL(designer.page.url()).pathname === '/password' && (await designer.page.locator('body').innerText()).includes('设置你自己的密码'), designer.page.url())
    await designer.page.screenshot({ path: join(OUT, 'line-designer-password.png') })
    const before = await designer.page.evaluate(async () => [(await fetch('/api/inbox')).status, (await fetch('/api/scenes')).status, new URL((await fetch('/projects')).url).pathname])
    check('and nothing else opens until then', before[0] === 403 && before[1] === 403 && before[2] === '/password', before)
    const chosen = `d-${stamp}-own-password`
    const form = designer.page.locator('[data-testid=password-form]')
    await form.locator('input[name=current]').fill(account.password)
    await form.locator('input[name=next]').fill(chosen)
    await form.locator('input[name=repeat]').fill(chosen)
    await Promise.all([designer.page.waitForURL((url) => url.pathname !== '/password', { timeout: 30_000 }), form.locator('button[type=submit]').click()])
    check('the designer signs in to the shop', new URL(designer.page.url()).pathname === '/', designer.page.url())
    const handed = await designer.page.evaluate(async ([email, password]) => (await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).status, [account.login, account.password])
    check('and the password the owner sent works no more', handed === 401, handed)
    const id = await quickProject(designer.page, base)
    const link = await proposalLink(designer.page, id)
    check('the designer makes a flat and sends it to a customer', /\/p\/[\w-]+$/.test(link ?? ''), link)
    const name = (await savedScene(designer.page, id)).name

    await owner.page.goto(`${base}/projects`, { waitUntil: 'networkidle' })
    check("the owner sees the designer's project", (await owner.page.locator(`a[href="/project/${id}"]`).count()) >= 1, name)
    // The owner makes the purchase orders; the designer sees them, but not what they cost.
    await owner.page.goto(`${base}/project/${id}`, { waitUntil: 'networkidle' })
    await owner.page.waitForSelector('[data-testid=quote-chip]', { timeout: 90_000 })
    await sleep(5000)
    await quotePanel(owner.page, 'customer')
    await owner.page.waitForFunction(() => !document.querySelector('[data-testid=po-make]')?.disabled, null, { timeout: 20_000 })
    await owner.page.locator('[data-testid=po-make]').click()
    await owner.page.waitForSelector('[data-testid=po-order]', { timeout: 20_000 })
    const costs = await owner.page.evaluate((id) => fetch(`/api/kitchen/purchases/${id}`).then((r) => r.json()), id)
    await designer.page.reload({ waitUntil: 'networkidle' })
    await designer.page.waitForSelector('[data-testid=quote-chip]', { timeout: 90_000 })
    await sleep(5000)
    await quotePanel(designer.page, 'customer')
    await designer.page.waitForSelector('[data-testid=po-order]', { timeout: 20_000 }).catch(() => {})
    const rows = designer.page.locator('[data-testid=po-order]')
    const shown = (await designer.page.locator('[data-testid=purchases]').innerText()).replace(/ /g, ' ')
    const prices = costs.orders.map((o) => String(o.total).replace(/\B(?=(\d{3})+$)/g, ' '))
    check('the designer sees the purchase orders', (await rows.count()) === costs.orders.length, [await rows.count(), costs.orders.length])
    check('but no purchase price on them', costs.orders.length > 0 && !prices.some((p) => shown.includes(p)), shown.slice(0, 300))
    check('and cannot make them again or send one', (await designer.page.locator('[data-testid=po-make]').count()) === 0 && (await designer.page.locator('[data-move=sent]').count()) === 0)
    const own = await designer.page.evaluate((id) => fetch(`/api/kitchen/purchases/${id}`).then((r) => r.text()), id)
    check('nor read the costs from the server', !costs.orders.some((o) => own.includes(`"total":${o.total}`)), own.slice(0, 200))
    for (const path of ['/prices', '/team', '/admin']) {
      await designer.page.goto(`${base}${path}`, { waitUntil: 'networkidle' })
      check(`the designer cannot open ${path}`, new URL(designer.page.url()).pathname !== path || (await designer.page.locator('h1').count()) === 0, designer.page.url())
    }
    for (const one of [owner, designer]) {
      check('no page reported an error', one.problems.length === 0, one.problems)
      await one.context.close()
    }
  },

  /**
   * Phone screenshots of plans as people send them, from upload to an automatic design with nobody
   * typing a length: every PNG in E2E_PLANS (made in a temporary folder, never a developer's own
   * picture). Run by name: `E2E_PLANS=<folder> bash scripts/e2e.sh phonePlans`.
   */
  async phonePlans({ page, check }, base) {
    const dir = process.env.E2E_PLANS
    if (!dir) return check('E2E_PLANS names a folder of pictures', false)
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.png')).sort()) {
      const id = await newDrawing(page, base)
      await housePanel(page)
      await page.locator('[data-testid=plan-file]').setInputFiles({ name: file, mimeType: 'image/png', buffer: readFileSync(join(dir, file)) })
      await page.waitForSelector('[data-testid=plan-picture]', { timeout: 20_000 })
      // The reader's models are fetched the first time: give it its time.
      const counted = await page.waitForSelector('[data-testid=plan-auto]', { timeout: 120_000 }).then(() => true).catch(() => false)
      const status = await page.locator('[data-testid=plan-status]').innerText().catch(() => '')
      await page.screenshot({ path: join(OUT, `phone-${file}-dialog.png`) })
      check(`${file}: sure of the size on its own, nobody asked for a length`, counted, status)
      await page.waitForSelector('[data-testid=plan-picture]', { state: 'detached', timeout: 20_000 }).catch(() => {})
      check(`${file}: the walls go up on their own`, (await page.locator('[data-testid=plan-picture]').count()) === 0)
      await page.waitForFunction(async (id) => Object.values((await (await fetch(`/api/scenes/${id}`)).json()).graph.nodes).some((n) => n.type === 'zone'), id, { timeout: 30_000 }).catch(() => {})
      await sleep(2500)
      const nodes = Object.values((await savedScene(page, id)).graph.nodes)
      const rooms = nodes.filter((node) => node.type === 'zone').length
      const marks = await page.locator('[data-open-wall-end]').count()
      await page.screenshot({ path: join(OUT, `phone-${file}-built.png`) })
      // The walls and rooms as built, to see what did not close.
      writeFileSync(join(OUT, `phone-${file}-built.json`), JSON.stringify(nodes.filter((node) => node.type === 'wall' || node.type === 'zone')))
      check(`${file}: rooms close, no wall end left to join`, rooms >= 4 && marks === 0, { rooms, marks, walls: nodes.filter((node) => node.type === 'wall').length })
      await housePanel(page)
      await page.locator('[data-testid=auto-design-read]').click()
      const read = await page.waitForSelector('[data-auto-room]', { timeout: 20_000 }).then(() => true).catch(() => false)
      check(`${file}: the automatic design takes the rooms`, read)
      if (!read) continue
      await page.locator('[data-testid=auto-design-make]').click()
      await page.waitForURL((url) => /\/project\//.test(url.pathname) && !url.pathname.endsWith(id), { timeout: 60_000 })
      await page.waitForSelector('[data-testid=quote-chip]', { timeout: 90_000 })
      await sleep(4000)
      const made = Object.values((await savedScene(page, new URL(page.url()).pathname.split('/').pop())).graph.nodes)
      const items = made.filter((node) => node.type === 'item').length
      const cabinets = made.filter((node) => node.type === 'cabinet').length
      await page.screenshot({ path: join(OUT, `phone-${file}-designed.png`) })
      check(`${file}: furnished and priced`, cabinets >= 1 && items >= 5, { cabinets, items })
    }
  },

  /**
   * Not a check: the traced picture at the top of the public page. The sample flat in warm wood,
   * modern furniture, satin stretch ceilings and the kitchen-living room's stepped edge with its
   * cove; a still by day from spot E2E_SPOT (1-based, default 1), and one by evening to see the
   * cove glow. Every spot's quick preview is saved too, to choose from. Run by name:
   * `E2E_SPOT=2 bash scripts/e2e.sh heroRender`; pictures in E2E_SHOTS (default e2e/out/landing).
   */
  async heroRender({ page, context, check }, base) {
    const dir = process.env.E2E_SHOTS ?? join(OUT, 'landing')
    mkdirSync(dir, { recursive: true })
    await context.addCookies([{ name: 'ks-lang', value: 'ru', url: base }])
    await page.goto(base, { waitUntil: 'networkidle' })
    await page.locator('[data-testid=quick-start]').click()
    await page.waitForURL(/\/project\//, { timeout: 90_000 })
    await page.waitForSelector('[data-testid=quote-chip]', { timeout: 90_000 })
    await sleep(12_000)
    await page.locator('[data-surface=icon-rail] button', { hasText: 'Планировка' }).click()
    await page.waitForSelector('[data-testid=surface-picker]', { timeout: 15_000 })
    await page.locator('[data-testid=style-picker] [data-style=warm]').click()
    await sleep(6000)
    await page.locator('[data-surface-tab=ceiling]').click()
    await page.locator('[data-ceiling-finish="ks-stretch-satin"]').click()
    await page.locator('[data-testid=ceiling-all]').click()
    await sleep(1500)
    await page.locator('[data-ceiling-room]').first().locator('[data-ceiling-cove]').check()
    await sleep(3000)
    await quotePanel(page, 'docs')
    await page.getByRole('button', { name: 'Фотореалистичный вид' }).click()
    await page.waitForSelector('[data-testid=render-aim]', { timeout: 120_000 })
    const kitchen = await page.locator('[role=dialog] select option', { hasText: 'Кухня' }).first().getAttribute('value')
    if (kitchen !== null) {
      await page.locator('[role=dialog] select').selectOption(kitchen)
      await page.waitForSelector('[data-testid=render-aim]', { timeout: 120_000 })
      await sleep(3000)
    }
    // E2E_COVE compares brightnesses of the cove's strip without a new build.
    if (process.env.E2E_COVE) await page.evaluate((n) => { window.__ksCove = n }, Number(process.env.E2E_COVE))
    const canvas = page.locator('[data-testid=render-canvas]')
    const save = (name, quality = 0.86) =>
      canvas.evaluate((c, q) => c.toDataURL('image/jpeg', q), quality).then((url) =>
        writeFileSync(join(dir, name), Buffer.from(url.split(',')[1], 'base64')),
      )
    const spots = await page.locator('[data-testid=render-aim] button', { hasText: /^\d$/ }).count()
    for (let i = 0; i < spots; i++) {
      await page.locator('[data-testid=render-aim] button', { hasText: new RegExp(`^${i + 1}$`) }).click()
      await sleep(2500)
      await save(`hero-aim-${i + 1}.jpg`)
    }
    const spot = Number(process.env.E2E_SPOT ?? 1)
    if (spots > 1) await page.locator('[data-testid=render-aim] button', { hasText: new RegExp(`^${spot}$`) }).click()
    await sleep(2000)
    const times = process.env.E2E_EVENING_ONLY ? [['Вечер', 'hero-night.jpg']] : [['День', 'hero.jpg'], ['Вечер', 'hero-night.jpg']]
    for (const [light, name] of times) {
      await page.locator('[data-testid=render-aim] button', { hasText: light }).click()
      await sleep(1500)
      await page.getByRole('button', { name: 'Создать изображение' }).click()
      await page.waitForSelector('[data-testid=render-progress][data-state=done]', { timeout: 600_000 })
      await sleep(1000)
      await save(name)
      if (light === 'День') {
        await page.locator('[role=dialog] button', { hasText: 'Другой ракурс' }).click()
        await page.waitForSelector('[data-testid=render-aim]', { timeout: 60_000 })
        await sleep(1500)
      }
    }
    check('a still by day and one by evening', true)
  },

  /**
   * Not a check: the public page whole, as wide as a desk and as a phone, to look at a redesign.
   * Run by name (`E2E_SHOT_TAG=after bash scripts/e2e.sh landingPages`); the pictures land in
   * E2E_SHOTS (default e2e/out/landing-review), named by the tag.
   */
  async landingPages({ check, browser }, base) {
    const dir = process.env.E2E_SHOTS ?? join(OUT, 'landing-review')
    const tag = process.env.E2E_SHOT_TAG ?? 'now'
    mkdirSync(dir, { recursive: true })
    for (const [name, options] of [
      ['desktop', { viewport: { width: 1440, height: 900 } }],
      ['phone', { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
    ]) {
      const context = await browser.newContext({ ...options, locale: 'zh-CN' })
      await context.addCookies([{ name: 'ks-lang', value: 'zh', url: base }])
      const page = await context.newPage()
      await page.goto(`${base}/welcome`, { waitUntil: 'networkidle' })
      // Down to the end and back, so every lazy picture has come.
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 600) {
          window.scrollTo(0, y)
          await new Promise((done) => setTimeout(done, 120))
        }
        window.scrollTo(0, 0)
      })
      await sleep(1500)
      const wide = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])
      check(`${name}: nothing is wider than the screen`, wide[0] <= wide[1], wide)
      await page.screenshot({ path: join(dir, `${tag}-${name}.png`), fullPage: true })
      await context.close()
    }
  },

  /**
   * Not a check: the pictures of the public page, made on a sample project in Russian. Run by name
   * (`bash scripts/e2e.sh shots`); they land in E2E_SHOTS (default e2e/out/landing) and are copied
   * by hand to apps/editor/public/landing. The plan is drawn here, not any developer's drawing.
   */
  async shots({ page, context, check, browser }, base) {
    const dir = process.env.E2E_SHOTS ?? join(OUT, 'landing')
    mkdirSync(dir, { recursive: true })
    const shot = (name, on = page) => on.screenshot({ path: join(dir, name), type: 'jpeg', quality: 82 })
    await context.addCookies([{ name: 'ks-lang', value: 'ru', url: base }])

    // 1. A plan from a picture: two rooms, a hall, windows and doors, ten millimetres a dot.
    await page.goto(base, { waitUntil: 'networkidle' })
    await page.locator('[data-task=plan]').click()
    await page.waitForURL(/\/project\//, { timeout: 90_000 })
    await page.waitForSelector('[data-testid=plan-file]', { timeout: 90_000, state: 'attached' })
    await sleep(4000)
    const png = await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 1200
      canvas.height = 800
      const pen = canvas.getContext('2d')
      pen.fillStyle = '#fff'
      pen.fillRect(0, 0, 1200, 800)
      pen.fillStyle = '#111'
      const bars = [
        [100, 100, 220, 120], [380, 100, 640, 120], [800, 100, 960, 120], [960, 100, 1100, 120],
        [100, 680, 300, 700], [390, 680, 1100, 700],
        [100, 100, 120, 700], [1080, 100, 1100, 700],
        [600, 120, 610, 420], [600, 500, 610, 680],
        [120, 420, 300, 430], [390, 420, 610, 430],
      ]
      for (const [x0, y0, x1, y1] of bars) pen.fillRect(x0, y0, x1 - x0, y1 - y0)
      pen.font = '28px sans-serif'
      pen.fillText('Кухня-гостиная', 220, 280)
      pen.fillText('Спальня', 780, 400)
      pen.fillText('Прихожая', 260, 570)
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'))
      return [...new Uint8Array(await blob.arrayBuffer())]
    })
    await page.locator('[data-testid=plan-file]').setInputFiles({ name: 'plan.png', mimeType: 'image/png', buffer: Buffer.from(png) })
    await page.waitForSelector('[data-testid=plan-picture]', { timeout: 20_000 })
    const box = await page.locator('[data-testid=plan-picture]').boundingBox()
    const at = (x, y) => [box.x + (x / 1200) * box.width, box.y + (y / 800) * box.height]
    await page.mouse.click(...at(100, 740))
    await page.mouse.click(...at(1100, 740))
    await page.locator('[data-testid=plan-length]').fill('10000')
    await page.waitForFunction(() => /\d/.test(document.querySelector('[data-testid=plan-found]')?.textContent ?? ''), null, { timeout: 30_000 })
    await sleep(1500)
    await shot('plan.jpg')

    // 2. A furnished flat with its price, the quote open beside it.
    await page.goto(base, { waitUntil: 'networkidle' })
    await page.locator('[data-testid=quick-start]').click()
    await page.waitForURL(/\/project\//, { timeout: 90_000 })
    await page.waitForSelector('[data-testid=quote-chip]', { timeout: 90_000 })
    await sleep(12_000)
    const id = new URL(page.url()).pathname.split('/').pop()
    // Warm oak and herringbone, and the ceilings in satin film, before anything is pictured.
    const planPanel = async () => {
      if ((await page.locator('[data-testid=surface-picker]').count()) === 0)
        await page.locator('[data-surface=icon-rail] button', { hasText: 'Планировка' }).click()
      await page.waitForSelector('[data-testid=surface-picker]', { timeout: 15_000 })
    }
    await planPanel()
    await page.locator('[data-testid=style-picker] [data-style=warm]').click()
    await sleep(6000)
    await page.locator('[data-surface-tab=ceiling]').click()
    await page.locator('[data-ceiling-finish="ks-stretch-satin"]').click()
    await page.locator('[data-testid=ceiling-all]').click()
    await sleep(1500)
    await quotePanel(page)
    await sleep(2500)
    await shot('editor.jpg')
    // 2b. A room's ceiling from below: a stepped edge with its lit cove.
    await planPanel()
    await page.locator('[data-surface-tab=ceiling]').click()
    const room = page.locator('[data-ceiling-room]').first()
    await room.locator('[data-ceiling-cove]').check()
    await sleep(2500)
    await room.locator('[data-ceiling-look]').click()
    await sleep(4000)
    await shot('ceiling.jpg')
    const wide = await browser.newContext({ viewport: { width: 1200, height: 630 }, locale: 'ru-RU' })
    await wide.addCookies([...(await context.cookies())])
    const og = await wide.newPage()
    await og.goto(`${base}/project/${id}`, { waitUntil: 'networkidle' })
    await og.waitForSelector('[data-testid=quote-chip]', { timeout: 90_000 })
    await sleep(12_000)
    await shot('og.jpg', og)
    await wide.close()

    // 3. The proposal on the customer's phone, on the page's own dark background.
    await quotePanel(page, 'customer')
    const make = page.locator('[data-testid=proposal-new]')
    await make.scrollIntoViewIfNeeded()
    await make.click()
    await page.waitForSelector('[data-testid=proposals] article', { timeout: 30_000 })
    const link = await page.evaluate(async (id) => (await fetch(`/api/kitchen/proposals/${id}`).then((r) => r.json())).proposals[0].url, id)
    // The phone large enough to read: its top, with the project's name, its total and the first
    // lines of what is in it, on a frame barely wider than the phone.
    const phone = await browser.newContext({ viewport: { width: 390, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ru-RU' })
    await phone.addCookies([{ name: 'ks-lang', value: 'ru', url: base }])
    const view = await phone.newPage()
    await view.goto(`${base}${new URL(link).pathname}#shop`, { waitUntil: 'networkidle' })
    await sleep(3000)
    const picture = (await view.screenshot({ type: 'png' })).toString('base64')
    await phone.close()
    const frame = await browser.newContext({ viewport: { width: 900, height: 900 } })
    const board = await frame.newPage()
    await board.setContent(`<body style="margin:0;height:900px;display:flex;align-items:center;justify-content:center;background:radial-gradient(60% 60% at 50% 45%,#232a3d,#12151d)"><img src="data:image/png;base64,${picture}" style="height:860px;border-radius:44px;border:8px solid #2a2d35;box-shadow:0 30px 80px rgba(0,0,0,.55)"></body>`)
    await sleep(500)
    await shot('proposal.jpg', board)
    await frame.close()

    // 4. The purchase orders made from the same project, one printed for its supplier.
    const order = page.locator('[data-testid=po-make]')
    await order.scrollIntoViewIfNeeded()
    await page.waitForFunction(() => !document.querySelector('[data-testid=po-make]')?.disabled, null, { timeout: 20_000 })
    await order.click()
    await page.waitForSelector('[data-testid=po-order]', { timeout: 20_000 })
    const [sheet] = await Promise.all([context.waitForEvent('page'), page.locator('[data-testid=po-order]').first().locator('[data-testid=po-print]').click()])
    await sheet.waitForSelector('[data-testid=po-sheet]', { timeout: 30_000 })
    const printed = sheet.url()
    await sheet.close()
    // The paper alone, sharp and large enough to read, on a dark ground like the page's own.
    const sharp = await browser.newContext({ viewport: { width: 1000, height: 1100 }, deviceScaleFactor: 2, locale: 'ru-RU' })
    await sharp.addCookies([...(await context.cookies())])
    const paperPage = await sharp.newPage()
    await paperPage.goto(printed, { waitUntil: 'networkidle' })
    await paperPage.waitForSelector('[data-testid=po-sheet]', { timeout: 30_000 })
    await sleep(1500)
    const paper = (await paperPage.locator('[data-testid=po-sheet]').screenshot({ type: 'png' })).toString('base64')
    await sharp.close()
    const desk = await browser.newContext({ viewport: { width: 1440, height: 860 } })
    const ground = await desk.newPage()
    await ground.setContent(`<body style="margin:0;height:860px;display:flex;align-items:center;justify-content:center;background:radial-gradient(60% 60% at 50% 45%,#232a3d,#12151d)"><img src="data:image/png;base64,${paper}" style="max-width:1300px;max-height:800px;border-radius:6px;box-shadow:0 30px 80px rgba(0,0,0,.55)"></body>`)
    await sleep(500)
    await shot('purchase.jpg', ground)
    await desk.close()
    check('five pictures and a share picture are made', true)
  },
}

export const SLOW = new Set(['still', 'tour'])
/** Run only when named. */
export const MANUAL = new Set(['shots', 'landingPages', 'heroRender', 'phonePlans'])
