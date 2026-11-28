// What every scenario needs: a browser with a real graphics card behind it, a way to say what
// should be true, and the few steps (new flat, open the quote) that most of them begin with.
import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(join(here, '..', 'package.json'))
const { chromium } = require('playwright-core')

export const OUT = process.env.E2E_OUT ?? join(here, 'out')
mkdirSync(OUT, { recursive: true })
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Headed Chrome: the editor draws with WebGPU, which a headless browser leaves black. */
export async function launch() {
  return chromium.launch({
    channel: 'chrome',
    headless: false,
    args: [
      '--enable-unsafe-webgpu',
      '--window-size=1440,900',
      // The window is often behind others while the tests run; it must keep drawing.
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--disable-background-timer-throttling',
    ],
  })
}

/** One scenario's page and what it found. Errors the page itself reports count as failures. */
export async function session(browser, name, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 860 },
    locale: 'zh-CN',
    acceptDownloads: true,
    ...options,
  })
  const page = await context.newPage()
  const failures = []
  const errors = []
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)))
  // A development server whose Turbopack state has gone bad answers every hot-reload connection
  // with "restart", and the page reloads for ever; say so instead of timing out on the first page.
  page.on('websocket', (socket) => {
    if (!socket.url().includes('/_next/hmr')) return
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload === 'string' && payload.includes('"type":"restart"'))
        errors.push('the development server sent "restart" and the page reloads: restart the server')
    })
  })
  page.on(
    'console',
    (message) =>
      message.type() === 'error' &&
      // A picture or model asked for and not there is reported by the check that needs it.
      !/Failed to load resource|favicon/.test(message.text()) &&
      errors.push(message.text().slice(0, 300)),
  )
  let checks = 0
  // E2E_TRACE=1 prints each check with the seconds since the scenario began: where a slow one waits.
  const began = Date.now()
  return {
    context,
    page,
    check(what, ok, detail = '') {
      checks++
      if (process.env.E2E_TRACE)
        console.log(`      ${((Date.now() - began) / 1000).toFixed(1).padStart(7)} s  ${ok ? 'ok' : 'FAIL'}  ${what}`)
      if (!ok) failures.push(`${what}${detail === '' ? '' : `: ${JSON.stringify(detail).slice(0, 300)}`}`)
    },
    async finish() {
      for (const error of new Set(errors)) failures.push(`the page reported: ${error}`)
      if (failures.length > 0)
        await page.screenshot({ path: join(OUT, `${name}-failed.png`) }).catch(() => {})
      await context.close()
      return { name, checks, failures }
    },
  }
}

/** The first page with every start shown: the plans are folded away under the three main ones. */
export async function allStarts(page, base) {
  await page.goto(base, { waitUntil: 'networkidle' })
  await page.locator('[data-testid=more-starts]').evaluate((details) => {
    details.open = true
  })
}

/** A flat from one of the plans on the first page, opened in the editor. Returns the project id. */
export async function newHome(page, base, plan = 'euro2') {
  await allStarts(page, base)
  await page.locator(`[data-start=${plan}]`).click()
  await page.waitForSelector('[data-testid=plan-preview] svg')
  await page.locator('dialog[open] button', { hasText: '创建' }).click()
  return opened(page)
}

/** A kitchen from the wizard as it stands, opened in the editor. Returns the project id. */
export async function newKitchen(page, base) {
  await page.goto(base, { waitUntil: 'networkidle' })
  await page.locator('[data-task=kitchen]').click()
  await page.waitForSelector('[data-testid=kitchen-preview]')
  await page.getByRole('button', { name: '创建' }).click()
  return opened(page)
}

/** An empty project to draw a plan into ("draw from a floor plan"), opened in the editor. Returns its id. */
export async function newDrawing(page, base) {
  await page.goto(base, { waitUntil: 'networkidle' })
  await page.locator('[data-task=plan]').click()
  await page.waitForURL(/\/project\//, { timeout: 90_000 })
  await page.waitForSelector('[data-surface=icon-rail]', { timeout: 90_000 })
  await sleep(6000)
  return new URL(page.url()).pathname.split('/').pop()
}

/** The floor plan panel, open. Clicking its tab while it is open would fold it away. */
export async function housePanel(page) {
  if ((await page.locator('[data-testid=cad-file]').count()) > 0) return
  await page.locator('[data-surface=icon-rail] button', { hasText: '户型' }).click()
}

async function opened(page) {
  await page.waitForURL(/\/project\//, { timeout: 90_000 })
  await page.waitForSelector('[data-testid=quote-chip]', { timeout: 90_000 })
  // The models of a new project are still arriving when its price is already shown.
  await sleep(7000)
  return new URL(page.url()).pathname.split('/').pop()
}

/** The quote panel, open, with the named section unfolded. */
export async function quotePanel(page, fold) {
  if ((await page.locator('[data-testid=quote-total]').count()) === 0)
    await page.locator('[data-testid=quote-chip]').click()
  await page.waitForSelector('[data-testid=quote-total]', { timeout: 20_000 })
  if (!fold) return
  const button = page.locator(`[data-fold=${fold}] > button`)
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click()
}

/** The saved scene, as the server has it. */
export const savedScene = (page, id) =>
  page.evaluate(
    (id) => fetch(`/api/scenes/${id}`, { cache: 'no-store' }).then((response) => response.json()),
    id,
  )

// ── The server with accounts on (scripts/e2e.sh starts it beside the other) ──

/** A password for a test account made in this run; never anyone's real one. */
export const testPassword = () => `t-${randomBytes(12).toString('base64url')}`

let adminState = null
/**
 * The address of the server with accounts, and the cookies of its administrator, who sets a
 * password through the one-time link on the first call.
 */
export async function accounts(browser) {
  const base = process.env.E2E_ACCOUNTS?.replace(/\/$/, '')
  const link = process.env.E2E_ADMIN_LINK
  if (!base || !link)
    throw new Error('no server with accounts: run through scripts/e2e.sh, or set E2E_ACCOUNTS and E2E_ADMIN_LINK')
  if (!adminState) {
    const context = await browser.newContext()
    const page = await context.newPage()
    await page.goto(`${base}${new URL(link).pathname}`, { waitUntil: 'networkidle' })
    const password = testPassword()
    await page.locator('input[name=name]').fill('E2E Admin')
    await page.locator('input[name=password]').fill(password)
    await page.locator('input[name=repeat]').fill(password)
    await Promise.all([page.waitForURL(`${base}/`, { timeout: 30_000 }), page.locator('form button[type=submit]').click()])
    adminState = await context.storageState()
    await context.close()
  }
  return { base, admin: adminState }
}

/**
 * One person in a browser window of their own. What their pages report as errors is collected in
 * `problems`, for the scenario to check.
 */
export async function person(browser, { state, locale = 'zh-CN', viewport = { width: 1440, height: 860 }, ...rest } = {}) {
  const context = await browser.newContext({ storageState: state, locale, viewport, acceptDownloads: true, ...rest })
  const page = await context.newPage()
  const problems = []
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 300)))
  page.on('console', (message) => message.type() === 'error' && !/Failed to load resource|favicon/.test(message.text()) && problems.push(message.text().slice(0, 300)))
  context.on('page', (other) => other.on('pageerror', (error) => problems.push(String(error).slice(0, 300))))
  return { context, page, problems }
}

/** Signs in through the login form and waits for wherever it leads. */
export async function signIn(page, base, login, password) {
  await page.goto(`${base}/login`, { waitUntil: 'networkidle' })
  await page.locator('input[name=email]').fill(login)
  await page.locator('input[name=password]').fill(password)
  await Promise.all([page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30_000 }), page.locator('form button[type=submit]').click()])
  if (new URL(page.url()).pathname !== '/password') return { password, changed: false }
  // A password someone else handed over: the person chooses their own before anything else.
  const own = testPassword()
  const form = page.locator('[data-testid=password-form]')
  await form.locator('input[name=current]').fill(password)
  await form.locator('input[name=next]').fill(own)
  await form.locator('input[name=repeat]').fill(own)
  await Promise.all([page.waitForURL((url) => url.pathname !== '/password', { timeout: 30_000 }), form.locator('button[type=submit]').click()])
  return { password: own, changed: true }
}

/** Sets a password through an invitation link, as the person it was made for. */
export async function acceptInvite(page, link, name) {
  await page.goto(link, { waitUntil: 'networkidle' })
  const password = testPassword()
  await page.locator('input[name=name]').fill(name)
  await page.locator('input[name=password]').fill(password)
  await page.locator('input[name=repeat]').fill(password)
  await Promise.all([page.waitForURL((url) => !url.pathname.startsWith('/join'), { timeout: 30_000 }), page.locator('form button[type=submit]').click()])
  return password
}
