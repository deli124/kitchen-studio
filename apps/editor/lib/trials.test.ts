import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  findTrialRequest,
  listTrialRequests,
  markInvited,
  requestTrial,
  setDismissed,
  suggestedLogin,
  TrialFormSchema,
  whatsappOf,
} from './trials'

let dir: string
const before = process.env.PASCAL_DATA_DIR
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ks-trials-'))
  process.env.PASCAL_DATA_DIR = dir
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  if (before === undefined) delete process.env.PASCAL_DATA_DIR
  else process.env.PASCAL_DATA_DIR = before
})

const form = (phone = '+7 (701) 123-45-67') => ({
  name: 'Мебель Плюс',
  contact: 'Айгерим',
  phone,
  city: 'Астана',
  kind: 'shop' as const,
})

test('the form wants a name, a contact, a phone with seven digits and a town, and nothing else', () => {
  expect(TrialFormSchema.safeParse(form()).success).toBe(true)
  expect(TrialFormSchema.safeParse({ ...form(), phone: '12-34' }).success).toBe(false)
  expect(TrialFormSchema.safeParse({ ...form(), phone: 'call me maybe' }).success).toBe(false)
  expect(TrialFormSchema.safeParse({ ...form(), name: 'x' }).success).toBe(false)
  expect(TrialFormSchema.safeParse({ ...form(), city: 'a'.repeat(61) }).success).toBe(false)
  expect(TrialFormSchema.safeParse({ ...form(), kind: 'crew' }).success).toBe(false)
  expect(TrialFormSchema.safeParse({ ...form(), status: 'invited' }).success).toBe(false)
})

test('the same phone asking twice while unread is one request; another phone is another', async () => {
  const first = await requestTrial(form(), 1_000)
  const again = await requestTrial({ ...form('8 701 123 45 67'), name: 'Другое' }, 2_000)
  // Written differently, but the digits after the country code differ: a different phone.
  expect(again !== 'full' && first !== 'full' && again.id !== first.id).toBe(true)
  const same = await requestTrial({ ...form('+7 701 1234567'), name: 'Мебель Плюс 2' }, 3_000)
  expect(same !== 'full' && first !== 'full' && same.id === first.id).toBe(true)
  const list = await listTrialRequests()
  expect(list.map((r) => r.name)).toEqual(['Мебель Плюс 2', 'Другое'])
})

test('opened for a shop it is no longer new; asking again then makes a new request', async () => {
  const made = await requestTrial(form())
  if (made === 'full') throw new Error('full')
  const done = await markInvited(made.id, 'shop12345678', '77011234567')
  expect(done?.status).toBe('invited')
  expect(await setDismissed(made.id, true)).toBe(false)
  const again = await requestTrial(form())
  expect(again !== 'full' && again.id !== made.id).toBe(true)
  expect((await findTrialRequest(made.id))?.login).toBe('77011234567')
  expect(await findTrialRequest('../../etc')).toBeNull()
})

test('set aside and brought back', async () => {
  const made = await requestTrial(form())
  if (made === 'full') throw new Error('full')
  expect(await setDismissed(made.id, true)).toBe(true)
  expect((await findTrialRequest(made.id))?.status).toBe('dismissed')
  expect(await setDismissed(made.id, false)).toBe(true)
  expect((await findTrialRequest(made.id))?.status).toBe('new')
})

test('no more than three hundred unread requests', async () => {
  for (let i = 0; i < 300; i++) {
    const made = await requestTrial(form(`+7 700 ${String(i).padStart(7, '0')}`))
    expect(made).not.toBe('full')
  }
  expect(await requestTrial(form('+7 777 999 99 99'))).toBe('full')
})

test('the login offered is the digits of the phone; WhatsApp opens on them', () => {
  expect(suggestedLogin({ phone: '+7 (701) 123-45-67' })).toBe('77011234567')
  expect(whatsappOf('+7 (701) 123-45-67')).toBe('https://wa.me/77011234567')
  expect(whatsappOf('12345')).toBeNull()
  expect(whatsappOf('')).toBeNull()
})
