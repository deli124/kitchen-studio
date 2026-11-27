import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Session } from './accounts'
import {
  applyPick,
  cleanPicks,
  FAVORITES_MAX,
  NO_PICKS,
  PickChangeSchema,
  pickedItems,
  placedPiece,
  RECENT_MAX,
  toggleFavorite,
} from './item-picks'
import { allowPicks, changePicks, picksFile, readPicks } from './item-picks-store'

describe('recent pieces', () => {
  test('the last one placed comes first, each once', () => {
    let picks = NO_PICKS
    for (const id of ['a', 'b', 'c', 'a']) picks = applyPick(picks, { used: id })
    expect(picks.recent).toEqual(['a', 'c', 'b'])
  })
  test('only the last dozen are kept', () => {
    let picks = NO_PICKS
    for (let i = 0; i < 20; i++) picks = applyPick(picks, { used: `p${i}` })
    expect(picks.recent).toHaveLength(RECENT_MAX)
    expect(picks.recent[0]).toBe('p19')
    expect(picks.recent.at(-1)).toBe(`p${20 - RECENT_MAX}`)
  })
  test('placing leaves the favourites alone', () => {
    const picks = applyPick({ favorites: ['x'], recent: [] }, { used: 'y' })
    expect(picks.favorites).toEqual(['x'])
  })
})

describe('favourites', () => {
  test('the star turns a piece on and off', () => {
    let picks = NO_PICKS
    picks = applyPick(picks, toggleFavorite(picks, 'sofa'))
    expect(picks.favorites).toEqual(['sofa'])
    expect(toggleFavorite(picks, 'sofa')).toEqual({ favorite: 'sofa', on: false })
    picks = applyPick(picks, toggleFavorite(picks, 'sofa'))
    expect(picks.favorites).toEqual([])
  })
  test('starred twice it is there once, newest first, and there is a limit', () => {
    let picks = applyPick(NO_PICKS, { favorite: 'a', on: true })
    picks = applyPick(picks, { favorite: 'b', on: true })
    picks = applyPick(picks, { favorite: 'a', on: true })
    expect(picks.favorites).toEqual(['a', 'b'])
    for (let i = 0; i < FAVORITES_MAX + 5; i++)
      picks = applyPick(picks, { favorite: `f${i}`, on: true })
    expect(picks.favorites).toHaveLength(FAVORITES_MAX)
  })
  test('unstarring what was not starred changes nothing', () => {
    expect(applyPick({ favorites: ['a'], recent: [] }, { favorite: 'b', on: false })).toEqual({
      favorites: ['a'],
      recent: [],
    })
  })
})

describe('what comes in', () => {
  test('a change is one of the two kinds, with a catalog id and nothing else', () => {
    expect(PickChangeSchema.safeParse({ used: 'ks-sofa-2' }).success).toBe(true)
    expect(PickChangeSchema.safeParse({ favorite: 'market-abc', on: true }).success).toBe(true)
    for (const bad of [
      { used: '../accounts' },
      { used: 'a/b' },
      { used: '' },
      { used: 'x'.repeat(121) },
      { favorite: 'a' },
      { favorite: 'a', on: 'yes' },
      { used: 'a', extra: 1 },
      null,
      [],
    ])
      expect(PickChangeSchema.safeParse(bad).success).toBe(false)
  })
  test('a stored list keeps only what makes sense', () => {
    expect(cleanPicks(null)).toEqual(NO_PICKS)
    expect(cleanPicks('x')).toEqual(NO_PICKS)
    expect(
      cleanPicks({ favorites: ['a', 'a', '../b', 3, 'c'], recent: 'no', other: ['z'] }),
    ).toEqual({ favorites: ['a', 'c'], recent: [] })
    expect(
      cleanPicks({ recent: Array.from({ length: 30 }, (_, i) => `r${i}`) }).recent,
    ).toHaveLength(RECENT_MAX)
  })
})

test('the pieces of a list, in its order, without those the catalog no longer has', () => {
  const catalog = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  expect(pickedItems(['c', 'gone', 'a'], catalog)).toEqual([{ id: 'c' }, { id: 'a' }])
})

describe('telling a placement in the scene', () => {
  const sofa = { type: 'item', asset: { id: 'ks-sofa-2' } }
  test('one new node of the armed piece is that piece placed', () => {
    expect(placedPiece([sofa], { id: 'ks-sofa-2' })).toBe('ks-sofa-2')
  })
  test('another piece, nothing armed, or many nodes at once (a project, a layout) are not', () => {
    expect(placedPiece([sofa], { id: 'ks-bed-160' })).toBeNull()
    expect(placedPiece([sofa], null)).toBeNull()
    expect(placedPiece([sofa, sofa, sofa], { id: 'ks-sofa-2' })).toBeNull()
    expect(placedPiece([], { id: 'ks-sofa-2' })).toBeNull()
    expect(placedPiece([{ type: 'wall' }], { id: 'ks-sofa-2' })).toBeNull()
  })
  test('the piece still following the pointer is not placed yet', () => {
    const following = { ...sofa, metadata: { isTransient: true } }
    expect(placedPiece([following], { id: 'ks-sofa-2' })).toBeNull()
    expect(placedPiece([{ ...sofa, metadata: { isTransient: false } }], { id: 'ks-sofa-2' })).toBe(
      'ks-sofa-2',
    )
    expect(
      placedPiece([{ type: 'cabinet', metadata: { isTransient: true } }], {
        id: 'cabinet',
        tool: 'cabinet',
      }),
    ).toBeNull()
  })
  test('a cabinet stands for the cabinet tile, which arms its own tool', () => {
    expect(placedPiece([{ type: 'cabinet' }], { id: 'cabinet', tool: 'cabinet' })).toBe('cabinet')
    expect(placedPiece([sofa], { id: 'cabinet', tool: 'cabinet' })).toBeNull()
  })
})

describe('where the picks are kept', () => {
  let dir: string
  const env = { data: process.env.PASCAL_DATA_DIR, accounts: process.env.KS_ACCOUNTS }
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ks-picks-'))
    process.env.PASCAL_DATA_DIR = dir
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
    for (const [key, value] of [
      ['PASCAL_DATA_DIR', env.data],
      ['KS_ACCOUNTS', env.accounts],
    ] as const)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
  })
  const person = (user: string, shop: string) =>
    ({ user: { id: user }, shop: { id: shop } }) as unknown as Session
  test('without accounts, one file for the one person at this computer', () => {
    delete process.env.KS_ACCOUNTS
    expect(picksFile(null)).toBe(join(dir, 'kitchen', 'picks', 'local.json'))
  })
  test('with accounts, a file of each person’s own in their shop, and none for nobody', () => {
    process.env.KS_ACCOUNTS = '1'
    expect(picksFile(null)).toBeNull()
    const a = picksFile(person('aaaaaaaaaaa1', 'shop00000001'))
    const b = picksFile(person('bbbbbbbbbbb2', 'shop00000001'))
    const c = picksFile(person('aaaaaaaaaaa1', 'shop00000002'))
    expect(a).toBe(join(dir, 'shops', 'shop00000001', 'kitchen', 'picks', 'aaaaaaaaaaa1.json'))
    expect(new Set([a, b, c]).size).toBe(3)
    expect(picksFile(person('../../x', 'shop00000001'))).toBeNull()
    expect(() => picksFile(person('aaaaaaaaaaa1', '../shop'))).toThrow()
  })
  test('changes made at once are all kept, one after another', async () => {
    delete process.env.KS_ACCOUNTS
    const file = picksFile(null)!
    expect(await readPicks(file)).toEqual(NO_PICKS)
    await Promise.all([
      ...Array.from({ length: 15 }, (_, i) => changePicks(file, { used: `p${i}` })),
      changePicks(file, { favorite: 'a', on: true }),
      changePicks(file, { favorite: 'b', on: true }),
    ])
    const kept = await readPicks(file)
    expect([...kept.favorites].sort()).toEqual(['a', 'b'])
    expect(kept.recent).toHaveLength(RECENT_MAX)
    expect(kept.recent[0]).toBe('p14')
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(kept)
  })
  test('a file cut short starts the lists again', async () => {
    delete process.env.KS_ACCOUNTS
    const file = picksFile(null)!
    await changePicks(file, { used: 'a' })
    const { writeFileSync } = await import('node:fs')
    writeFileSync(file, '{"recent": ["a"')
    expect(await readPicks(file)).toEqual(NO_PICKS)
  })
})

test('a person may change their picks often, not without end', () => {
  const now = 1_000_000
  let allowed = 0
  for (let i = 0; i < 200; i++) if (allowPicks('someone', now)) allowed++
  expect(allowed).toBe(120)
  expect(allowPicks('someone else', now)).toBe(true)
  expect(allowPicks('someone', now + 61_000)).toBe(true)
})
