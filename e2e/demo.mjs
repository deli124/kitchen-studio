// Makes the demo: a browser goes through the whole of the app as a shop would, from a CAD drawing
// to what the customer sees on a phone, and what it saw is put on one page with a film of it.
//
//   bash scripts/demo.sh            builds nothing: run deploy/build.sh first
//
// The first part is filmed (a few minutes, no waiting); the second, where pictures are traced, is
// only photographed, because nobody wants to watch a progress bar. Everything lands in demo/out.
import { copyFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { demoDrawing } from './demo-drawing.mjs'
import { launch, OUT, quotePanel, savedScene, sleep } from './lib.mjs'

const base = (process.argv[2] ?? '').replace(/\/$/, '')
if (!base) {
  console.error('Give the address of the running app, e.g. http://localhost:3197')
  process.exit(2)
}
const number = (text) => Number(String(text).replace(/[^\d]/g, ''))
const steps = []
const facts = {}
/** The demo is not made of something that did not work: it stops and says what. */
function need(ok, what, detail = '') {
  if (ok) return
  console.error(`The demo stopped: ${what} ${JSON.stringify(detail)}`)
  process.exit(1)
}
/** A step of the demo: a picture of the page (or of one part of it) and what it shows. */
async function shot(target, key, zh, ru, options = {}) {
  const file = `${String(steps.length + 1).padStart(2, '0')}-${key}.png`
  await target.screenshot({ path: join(OUT, file), ...options })
  steps.push({ file, zh, ru })
  console.log(`  ${file}  ${zh}`)
}

const browser = await launch()
const view = { viewport: { width: 1440, height: 860 }, locale: 'zh-CN', acceptDownloads: true }

// ── Filmed: from a drawing to a priced design and its papers. ──
console.log('Part 1: from a CAD drawing to a priced design (filmed)')
const filmed = await browser.newContext({ ...view, recordVideo: { dir: OUT, size: view.viewport } })
let page = await filmed.newPage()
await page.goto(base, { waitUntil: 'networkidle' })
await sleep(1500)
await shot(page, 'start', '工作台：十个内置户型、单间、厨房向导，或者从空白开始', 'Рабочий стол: десять готовых планировок, отдельные комнаты, мастер кухни или чистый лист')
await page.locator('[data-start=blank]').click()
await sleep(800)
await page.locator('dialog[open] button', { hasText: '创建' }).click()
await page.waitForURL(/\/project\//, { timeout: 90_000 })
await page.waitForSelector('[data-surface=icon-rail]', { timeout: 90_000 })
await sleep(6000)
const drawn = new URL(page.url()).pathname.split('/').pop()
await page.locator('[data-surface=icon-rail] button', { hasText: '户型' }).click()
await sleep(1200)
await page.locator('[data-testid=cad-file]').setInputFiles({ name: 'flat.dxf', mimeType: 'application/dxf', buffer: Buffer.from(demoDrawing()) })
await sleep(6500)
await shot(page, 'cad', '导入 CAD 户型图（DXF）：墙、门、窗按真实尺寸生成，房间自动找出', 'Импорт плана из CAD (DXF): стены, двери и окна в настоящем размере, комнаты находятся сами')
await page.locator('[data-testid=auto-design-read]').click()
await page.waitForSelector('[data-auto-room]', { timeout: 20_000 })
await sleep(1500)
facts.uses = await page.locator('[data-auto-room]').evaluateAll((all) => all.map((one) => one.selectedOptions[0]?.textContent ?? ''))
need(facts.uses.some((use) => use.includes('客') || use.includes('厨')) && facts.uses.some((use) => use.includes('卧')), 'the rooms should be told apart: one to live in, one to sleep in', facts.uses)
await page.locator('[data-testid=auto-design] [data-style=warm]').click()
await sleep(800)
await shot(page, 'auto-rooms', '自动设计：软件判断每个房间的用途，可以逐个改，再选一种整屋风格', 'Автодизайн: программа сама определяет назначение каждой комнаты, его можно поменять; затем стиль всего дома')
await page.locator('[data-testid=auto-design-make]').click()
await page.waitForURL((url) => /\/project\//.test(url.pathname) && !url.pathname.endsWith(drawn), { timeout: 60_000 })
await page.waitForSelector('[data-testid=quote-chip]', { timeout: 90_000 })
await sleep(9000)
const id = new URL(page.url()).pathname.split('/').pop()
const made = Object.values((await savedScene(page, id)).graph.nodes)
const rooms = made.filter((node) => node.type === 'zone')
need(rooms.length === 4, 'the drawing should give four rooms', rooms.length)
need(made.filter((node) => node.type === 'item').length >= 15 && made.filter((node) => node.type === 'cabinet').length >= 2, 'every room should be furnished', [made.filter((node) => node.type === 'item').length, made.filter((node) => node.type === 'cabinet').length])
need(rooms.every((room) => room.name && !/^房间 \d+$/.test(room.name)), 'the rooms should be named after their use', rooms.map((room) => room.name))
facts.names = rooms.map((room) => room.name)
await shot(page, 'designed', '一键生成：家具、橱柜、软装全部摆好，报价同时算出', 'Один клик: мебель, кухня и декор расставлены, смета уже посчитана')
await quotePanel(page, 'price')
await sleep(1500)
facts.furniture = number(await page.locator('[data-testid=quote-total]').innerText())
need(facts.furniture > 500_000, 'the furniture should come to a real sum', facts.furniture)
await shot(page, 'quote', '实时报价：板材、门板、台面、五金逐项列出，改设计总价跟着变', 'Смета в реальном времени: плиты, фасады, столешница, фурнитура; меняется вместе с проектом')
await page.locator('label', { hasText: '含装修施工' }).click()
await sleep(2500)
facts.total = number(await page.locator('[data-testid=quote-total]').innerText())
await page.locator('[data-fold=price]').evaluate((fold) => fold.querySelector('li:last-child')?.scrollIntoView({ block: 'center' }))
await sleep(1200)
await shot(page, 'works', '含装修施工：地面、墙面、吊顶、电路点位、电线和配电箱按户型自动算量', 'С ремонтом: полы, стены, потолки, точки, кабель и щит считаются по плану')
await page.locator('[data-testid=budget-input]').scrollIntoViewIfNeeded()
await page.locator('[data-testid=budget-input]').fill(String(Math.round((facts.total * 1.2) / 1000) * 1000))
await sleep(1200)
await page.locator('[data-testid=budget-fit]').click()
await page.waitForSelector('[data-testid=budget-result]', { timeout: 20_000 })
await sleep(1500)
await shot(page, 'budget', '预算模式：填客户预算，一键配出预算内最好的门板、台面、抽屉', 'Бюджет клиента: один клик подбирает лучшие фасады, столешницу и ящики в его пределах')
if ((await page.locator('[data-testid=budget-apply]').count()) > 0) await page.locator('[data-testid=budget-apply]').click()
await sleep(3000)
facts.fitted = number(await page.locator('[data-testid=quote-total]').innerText())

await page.goto(`${base}/drawings/${id}`, { waitUntil: 'networkidle' })
await page.waitForSelector('.kd-page', { timeout: 30_000 })
await sleep(1500)
facts.sheets = await page.locator('.kd-page').count()
const sheet = async (inside, key, zh, ru) => {
  const found = page.locator('.kd-page', { has: page.locator(inside) }).first()
  await found.scrollIntoViewIfNeeded()
  await sleep(1800)
  await shot(found, key, zh, ru)
}
await shot(page.locator('.kd-page').first(), 'plan', `图纸：平面图、施工图、立面图共 ${facts.sheets} 张，可打印和导出 DXF`, `Чертежи: план, рабочие листы и развёртки, всего ${facts.sheets}; печать и DXF`)
await sheet('[data-testid=wiring-plan]', 'wiring', '电路回路图：配电箱、分回路、断路器、线径和每路米数', 'Электрика: щит, группы, автоматы, сечение кабеля и метраж каждой линии')
await sheet('[data-tile-room]', 'tiles', '排砖图：每块砖画出来，整砖、切砖、需购块数', 'Раскладка плитки: каждая плитка, целые, резаные и сколько купить')
const elevation = page.locator('.kd-page').last()
await elevation.scrollIntoViewIfNeeded()
await sleep(1500)
await shot(elevation, 'elevation', '柜体立面图：每个柜子的宽度和编号，给车间和安装用', 'Развёртки: ширина и номер каждого шкафа, для цеха и монтажа')
await page.goto(`${base}/quote/${id}`, { waitUntil: 'networkidle' })
await page.waitForSelector('[data-testid=sheet-total]', { timeout: 30_000 })
await sleep(2000)
await shot(page, 'quote-sheet', '客户报价单：可打印，另有合同、开料图、板件标签、Excel', 'Смета для клиента: печать; есть договор, раскрой, этикетки и Excel')
await page.goto(`${base}/project/${id}`, { waitUntil: 'networkidle' })
await page.waitForSelector('[data-testid=quote-chip]', { timeout: 90_000 })
await sleep(6000)
const video = page.video()
await filmed.close()
if (video) renameSync(await video.path(), join(OUT, 'walkthrough.webm'))

// ── Photographed: the traced pictures, the film of the home, and the customer's phone. ──
console.log('Part 2: pictures, the tour and the customer (not filmed: it waits on the tracer)')
const quiet = await browser.newContext(view)
page = await quiet.newPage()
await page.goto(`${base}/project/${id}`, { waitUntil: 'networkidle' })
await page.waitForSelector('[data-testid=quote-chip]', { timeout: 90_000 })
await sleep(7000)
await quotePanel(page, 'docs')
await page.getByRole('button', { name: '高清效果图' }).click()
await page.waitForSelector('[data-testid=render-aim]', { timeout: 120_000 })
await page.getByRole('button', { name: '开始渲染' }).click()
await page.waitForSelector('[data-testid=render-progress][data-state=done]', { timeout: 600_000 })
await sleep(1500)
await shot(page, 'render', '高清效果图：光线追踪加降噪，在浏览器里直接出图', 'Фотореалистичный рендер: трассировка лучей и шумоподавление прямо в браузере')
await page.locator('[data-mode=pano]').click()
await page.locator('[data-testid=pano-size]').selectOption('2K')
await page.locator('[data-testid=tour-all]').click()
await page.waitForSelector('[data-testid=tour-strip]', { timeout: 1_800_000 })
await sleep(4000)
facts.rooms = await page.locator('[data-tour-stop]').count()
need(facts.rooms >= 3, 'the tour should have a panorama for nearly every room', facts.rooms)
await shot(page, 'tour', `全屋漫游：${facts.rooms} 个房间各一张 720° 全景，点门口走到隔壁，带户型小地图`, `Тур по дому: панорама 720° в каждой из ${facts.rooms} комнат, переход через двери, мини-карта`)
await page.locator('[role=dialog] button[aria-label=关闭]').click()
await quotePanel(page, 'customer')
const film = page.locator('[data-testid=tour-film]')
await film.waitFor({ timeout: 20_000 })
await film.scrollIntoViewIfNeeded()
const [download] = await Promise.all([page.waitForEvent('download', { timeout: 180_000 }), film.click()])
const filmName = `tour-film.${download.suggestedFilename().split('.').pop()}`
copyFileSync(await download.path(), join(OUT, filmName))
await page.getByRole('button', { name: '生成客户链接（价格会冻结）' }).click()
await page.waitForSelector('[data-testid=proposals] article', { timeout: 30_000 })
await sleep(1000)
await shot(page, 'proposal', '客户方案：冻结报价生成链接，看客户是否已读、已确认，可直接发 WhatsApp', 'Предложение клиенту: смета фиксируется, ссылка, видно, открыл ли и подтвердил ли; отправка в WhatsApp')
const link = await page.evaluate(async (id) => (await fetch(`/api/kitchen/proposals/${id}`).then((r) => r.json())).proposals[0].url, id)
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN' })
const customer = await phone.newPage()
await customer.goto(new URL(new URL(link, base).pathname, base).href, { waitUntil: 'networkidle' })
await customer.waitForSelector('[data-testid=kp-tour] canvas', { timeout: 30_000 })
await sleep(5000)
await shot(customer, 'phone-tour', '客户在手机上：打开链接就是全屋漫游', 'Клиент на телефоне: по ссылке сразу открывается тур по дому')
await customer.evaluate(() => window.scrollTo(0, document.body.scrollHeight * 0.45))
await sleep(1500)
await shot(customer, 'phone-quote', '往下是报价和在线确认，确认后门店这边立刻看到', 'Ниже смета и подтверждение онлайн; салон видит его сразу')
await phone.close()
await quiet.close()
await browser.close()

// ── The page. ──
const health = await fetch(`${base}/api/health`).then((response) => response.json()).catch(() => ({}))
const money = (value) => `${new Intl.NumberFormat('ru-RU').format(value)} ₸`
const phoneShots = new Set(['phone-tour', 'phone-quote'])
const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Kitchen Studio · Demo</title>
<style>
  :root { color-scheme: light; --ink: #1c1a17; --soft: #6b645a; --line: #e4ddd0; --paper: #faf8f4; --accent: #b8863b; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 16px/1.55 system-ui, -apple-system, "Segoe UI", "PingFang SC", sans-serif; }
  main { max-width: 1120px; margin: 0 auto; padding: 40px 16px 80px; }
  h1 { font-size: clamp(28px, 5vw, 44px); line-height: 1.15; margin: 0 0 12px; letter-spacing: -0.01em; }
  h2 { font-size: 22px; margin: 56px 0 16px; }
  .lead { color: var(--soft); max-width: 62ch; margin: 0 0 6px; }
  .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin: 28px 0 8px; padding: 0; list-style: none; }
  .facts li { background: #fff; border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px; }
  .facts b { display: block; font-size: 22px; font-variant-numeric: tabular-nums; }
  .facts span { color: var(--soft); font-size: 13px; }
  video { width: 100%; border-radius: 12px; border: 1px solid var(--line); background: #000; display: block; }
  .films { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 20px; }
  .films p { color: var(--soft); font-size: 14px; margin: 8px 0 0; }
  ol { list-style: none; padding: 0; margin: 0; display: grid; gap: 28px; counter-reset: step; }
  ol li { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 20px; align-items: start; counter-increment: step; }
  ol li.phone { grid-template-columns: minmax(0, 220px) minmax(0, 1fr); }
  ol img { width: 100%; border-radius: 10px; border: 1px solid var(--line); display: block; background: #fff; }
  ol .zh { font-weight: 600; margin: 0 0 6px; }
  ol .zh::before { content: counter(step, decimal-leading-zero) "  "; color: var(--accent); font-variant-numeric: tabular-nums; }
  ol .ru { color: var(--soft); margin: 0; font-size: 15px; }
  footer { margin-top: 56px; color: var(--soft); font-size: 13px; border-top: 1px solid var(--line); padding-top: 16px; }
  @media (max-width: 720px) { ol li, ol li.phone { grid-template-columns: 1fr; } ol li.phone img { max-width: 240px; } }
</style>
</head>
<body>
<main>
  <h1>Kitchen Studio</h1>
  <p class="lead">从一张 CAD 户型图，到带报价、图纸、效果图和全屋漫游的方案，再到客户手机上的确认。下面每一步都是软件自己跑出来的真实画面。</p>
  <p class="lead">От плана из CAD до проекта со сметой, чертежами, рендерами и туром по дому, и до подтверждения клиента на телефоне. Каждый шаг ниже снят с работающей программы.</p>
  <ul class="facts">
    <li><b>${steps.length}</b><span>步 · шагов</span></li>
    <li><b>${facts.rooms ?? '–'}</b><span>个房间自动设计 · комнат</span></li>
    <li><b>${facts.sheets ?? '–'}</b><span>张图纸 · листов</span></li>
    <li><b>${facts.total ? money(facts.total) : '–'}</b><span>家具加装修报价（示例价）· мебель и ремонт (образец цен)</span></li>
  </ul>
  <h2>全程录屏 · Запись экрана</h2>
  <div class="films">
    <div><video controls preload="metadata" src="walkthrough.webm"></video><p>从导入 CAD 到出图纸，没有剪辑 · От импорта CAD до чертежей, без монтажа</p></div>
    <div><video controls preload="metadata" src="${filmName}"></video><p>软件生成的漫游视频，可直接发给客户 · Видео-тур, который программа делает для клиента</p></div>
  </div>
  <h2>逐步说明 · По шагам</h2>
  <ol>
${steps.map((step) => `    <li${phoneShots.has(step.file.replace(/^\d+-|\.png$/g, '')) ? ' class="phone"' : ''}><img src="${step.file}" alt="" loading="lazy"><div><p class="zh">${step.zh}</p><p class="ru">${step.ru}</p></div></li>`).join('\n')}
  </ol>
  <footer>构建 · сборка ${health.build ?? '?'} · ${new Date().toISOString().slice(0, 10)} · 价格为示例数字 · цены условные</footer>
</main>
</body>
</html>
`
writeFileSync(join(OUT, 'index.html'), html)
writeFileSync(join(OUT, 'steps.json'), JSON.stringify({ build: health.build, facts, steps }, null, 1))
console.log(`Demo: ${steps.length} steps. Open ${join(OUT, 'index.html')}`)
