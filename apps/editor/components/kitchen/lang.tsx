'use client'

import { LANGS, type Lang, type MessageKey, translate } from '@kitchen/quote/messages'
import { createContext, type ReactNode, useContext, useMemo } from 'react'
import { LANG_COOKIE } from '@/lib/kitchen-lang'

const LangContext = createContext<Lang>('ru')

export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>
}

export function useT() {
  const lang = useContext(LangContext)
  return useMemo(
    () => ({
      lang,
      t: (key: MessageKey, values?: Record<string, string | number>) =>
        translate(lang, key, values),
    }),
    [lang],
  )
}

export function LangPicker({ className = '' }: { className?: string }) {
  const { lang, t } = useT()
  return (
    <select
      aria-label={t('language')}
      className={`h-8 min-w-0 rounded-lg border border-border bg-background px-2 text-foreground text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}
      onChange={(event) => {
        // biome-ignore lint/suspicious/noDocumentCookie: the server reads it on the next request
        document.cookie = `${LANG_COOKIE}=${event.target.value}; path=/; max-age=31536000; samesite=lax`
        const url = new URL(window.location.href)
        url.searchParams.delete('lang')
        window.location.replace(url)
      }}
      value={lang}
    >
      {LANGS.map((option) => (
        <option key={option.code} value={option.code}>
          {option.name}
        </option>
      ))}
    </select>
  )
}
