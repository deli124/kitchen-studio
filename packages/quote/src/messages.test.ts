import { expect, test } from 'bun:test'
import { buildKitchen, DEFAULT_BRIEF } from './layout'
import { formatMoney, MESSAGES, pickLang, translate } from './messages'
import { DEFAULT_PROJECT_OPTIONS, ORDER_STATUSES, SAMPLE_PRICE_BOOK } from './price-book'
import { buildQuote } from './quote'

test('every message has all four languages and the same placeholders', () => {
  for (const [key, row] of Object.entries(MESSAGES)) {
    expect(row).toHaveLength(4)
    const holes = row.map((text) => (text.match(/\{\w+\}/g) ?? []).sort().join())
    for (const text of row) expect(text.trim(), key).not.toBe('')
    expect(new Set(holes).size, key).toBe(1)
  }
})

test('every quote line, part, unit, role, appliance and warning has a name', () => {
  const q = buildQuote(
    buildKitchen({ ...DEFAULT_BRIEF }),
    SAMPLE_PRICE_BOOK,
    DEFAULT_PROJECT_OPTIONS,
  )
  const keys = [
    ...q.lines.flatMap((l) => [`l_${l.key}`, `u_${l.unit}`, `g_${l.group}`]),
    ...q.takeoff.parts.map((p) => `p_${p.kind}`),
    ...q.takeoff.modules.map((m) => `r_${m.role}`),
    ...Object.keys(q.takeoff.appliances).map((a) => `a_${a}`),
    ...Object.keys(SAMPLE_PRICE_BOOK.hardware).map((h) => `l_${h}`),
    ...['frontLower', 'frontUpper', 'worktop', 'carcass', 'handle'].map((x) => `t_${x}`),
    ...ORDER_STATUSES.map((x) => `o_${x}`),
    ...[
      'login',
      'prices',
      'project_deleted',
      'invited',
      'member_disabled',
      'member_enabled',
      'member_removed',
      'member_role',
      'password_link',
      'proposal_sent',
      'proposal_accepted',
      'proposal_revoked',
    ].map((x) => `audit_${x}`),
    ...[
      'samplePrices',
      'noSheetPrice',
      'oversize',
      'unknownMesh',
      'worktopTooDeep',
      'worktopTooLong',
      'empty',
    ].map((w) => `w_${w}`),
  ]
  for (const key of keys) expect(MESSAGES[key], key).toBeDefined()
})

test('language choice and formatting', () => {
  expect(pickLang(['kk-KZ', 'ru'])).toBe('kk')
  expect(pickLang(['fr', 'zh-Hans-CN'])).toBe('zh')
  expect(pickLang([])).toBe('ru')
  expect(translate('en', 'tooNarrow', { n: 2700 })).toContain('2700 mm')
  expect(formatMoney('ru', 1234567, 'KZT')).toBe('1 234 567 ₸')
})
