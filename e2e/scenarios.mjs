// What a shop does with the app, step by step, and what must be true after each step. Each
// scenario makes its own project, so they can run in any order and by themselves.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { allStarts, housePanel, newDrawing, newHome, newKitchen, OUT, quotePanel, savedScene, sleep } from './lib.mjs'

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
    await page.locator('button', { hasText: '生成墙' }).click()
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
    await page.locator('button', { hasText: '生成墙' }).click()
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
    await page.locator('[data-testid=pano-size]').selectOption('2K')
    // One room's panorama first: when it is done it has to be there to look round in, over the
    // whole picture, and turn when it is dragged.
    await page.getByRole('button', { name: '渲染全景' }).click()
    await page.waitForSelector('[role=dialog] [data-testid=pano-viewer] canvas', { timeout: 600_000 })
    await sleep(4000)
    const frame = await page.locator('[data-testid=render-canvas]').boundingBox()
    const viewer = page.locator('[role=dialog] [data-testid=pano-viewer]')
    const lies = await viewer.boundingBox()
    check('the finished panorama covers the picture', Math.abs(lies.width - frame.width) < 2 && Math.abs(lies.height - frame.height) < 2 && lies.height > 200, [lies, frame])
    const before = await viewer.screenshot()
    await page.mouse.move(lies.x + lies.width / 2, lies.y + lies.height / 2)
    await page.mouse.down()
    await page.mouse.move(lies.x + lies.width / 2 - 260, lies.y + lies.height / 2 + 20, { steps: 12 })
    await page.mouse.up()
    await sleep(800)
    const after = await viewer.screenshot()
    check('and turns when it is dragged', !before.equals(after))
    await page.screenshot({ path: join(OUT, 'pano-single.png') })
    await page.getByRole('button', { name: '换个角度' }).click()
    await page.waitForSelector('[data-testid=tour-all]', { timeout: 30_000 })
    await page.locator('[data-testid=tour-all]').click()
    await page.waitForSelector('[data-testid=tour-strip]', { timeout: 1_500_000 })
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
    const sofa = await page.evaluate(() => Object.values(window.__ksNodes()).find((n) => n.type === 'item' && n.asset.id === 'ks-sofa-2'))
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
    check('replace offers only the same kind, the original first', offered.length >= 3 && offered[0] === 'ks-sofa-2' && offered.every((id) => id.includes('sofa')), offered)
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
    check('however many were tried, one undo brings the original back', (await node(sofa.id)).asset.id === 'ks-sofa-2', (await node(sofa.id)).asset.id)
    await page.locator(`[data-replace-id="${offered[1]}"]`).click()
    await sleep(1200)
    await page.locator('[data-testid=replace-restore]').click()
    await sleep(1200)
    check('"put the original back" does', (await node(sofa.id)).asset.id === 'ks-sofa-2')
    await page.locator('[data-testid=item-turn]').click()
    await sleep(800)
    check('turn is a quarter', Math.abs((await node(sofa.id)).rotation[1] - kept.rotation[1] - Math.PI / 2) < 1e-6)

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
}

export const SLOW = new Set(['still', 'tour'])
