import { isLang, type Lang, pickLang } from '@kitchen/quote/messages'

export const LANG_COOKIE = 'ks-lang'
export const LANG_HEADER = 'x-kitchen-lang'

/** An explicit choice wins over the browser's languages. */
export function resolveLang(
  query: string | null,
  cookie: string | undefined,
  accept: string | null,
): Lang {
  if (isLang(query)) return query
  if (isLang(cookie)) return cookie
  return pickLang((accept ?? '').split(','))
}

/** The editor's own catalogs use BCP 47 tags. */
export function editorLocale(lang: Lang): string {
  return lang === 'zh' ? 'zh-CN' : lang
}
