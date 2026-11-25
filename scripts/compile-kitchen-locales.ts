/**
 * Kitchen Studio ships the languages its shops use. Upstream leaves unreviewed
 * Chinese drafts out of its packs, and has no Russian or Kazakh at all.
 *
 * - zh-CN: every draft is compiled in (machine-translated, not proofread).
 * - ru, kk: i18n/kitchen/ru-kk.tsv, matched by English text. Anything missing stays English.
 *
 * Run: bun scripts/compile-kitchen-locales.ts
 */
import { compileMessage } from '@lingui/message-utils/compileMessage'
import { parsePo } from 'pofile-ts'

const dir = `${import.meta.dir}/../packages/editor/src/i18n/locales`
const read = async (locale: string) =>
  parsePo(await Bun.file(`${dir}/${locale}/messages.po`).text())
const placeholders = (text: string) => (text.match(/\{\w+/g) ?? []).sort().join()

async function write(locale: string, messages: Record<string, string>) {
  const compiled = Object.fromEntries(
    Object.entries(messages).map(([id, text]) => [id, compileMessage(text)]),
  )
  const body = `/*eslint-disable*/import type{Messages}from"@lingui/core";export const messages=JSON.parse(${JSON.stringify(JSON.stringify(compiled))}) as Messages;`
  await Bun.write(`${dir}/${locale}/messages.ts`, body)
  console.log(locale, Object.keys(compiled).length)
}

const english: Record<string, string> = {}
for (const item of (await read('en')).items)
  if (item.msgid) english[item.msgid] = item.msgstr[0] ?? ''

const chinese: Record<string, string> = {}
for (const item of (await read('zh-CN')).items) {
  const text = item.msgstr[0]
  if (item.msgid && text && placeholders(text) === placeholders(english[item.msgid] ?? ''))
    chinese[item.msgid] = text
}
await write('zh-CN', chinese)

const rows = (await Bun.file(`${import.meta.dir}/../i18n/kitchen/ru-kk.tsv`).text())
  .split('\n')
  .filter(Boolean)
  .map((line) => line.split('\t'))
for (const [locale, column] of [
  ['ru', 1],
  ['kk', 2],
] as const) {
  const byText = new Map<string, string>()
  for (const row of rows) {
    if (row.length !== 3 || !row[column]) throw new Error(`Bad row: ${row.join('|')}`)
    if (placeholders(row[0]!) !== placeholders(row[column]!))
      throw new Error(`Placeholders differ: ${row[0]}`)
    byText.set(row[0]!, row[column]!)
  }
  const messages: Record<string, string> = {}
  for (const [id, text] of Object.entries(english)) {
    const translated = byText.get(text)
    if (translated) messages[id] = translated
  }
  await write(locale, messages)
}
