import { type MessageKey, translate } from '@kitchen/quote/messages'
import { cookies, headers } from 'next/headers'
import { LANG_COOKIE, LANG_HEADER, resolveLang } from './kitchen-lang'

export async function serverLang() {
  const [h, c] = await Promise.all([headers(), cookies()])
  return resolveLang(h.get(LANG_HEADER), c.get(LANG_COOKIE)?.value, h.get('accept-language'))
}

export async function serverT() {
  const lang = await serverLang()
  return {
    lang,
    t: (key: MessageKey, values?: Record<string, string | number>) => translate(lang, key, values),
  }
}
