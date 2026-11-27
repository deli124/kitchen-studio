import { registerBundledLocales } from '@pascal-app/editor/locales'
import type { Metadata } from 'next'
import { Noto_Sans } from 'next/font/google'
import localFont from 'next/font/local'
import { headers } from 'next/headers'
import { ErrorReports } from '@/components/error-reports'
import { LangProvider } from '@/components/kitchen/lang'
import { type Me, MeProvider } from '@/components/kitchen/me'
import { accountsEnabled, readOnly } from '@/lib/accounts'
import { registerDevLocales } from '@/lib/dev-locales'
import { editorLocale } from '@/lib/kitchen-lang'
import { serverT } from '@/lib/kitchen-server-lang'
import { currentSession } from '@/lib/shop-context'
import { PASCAL_LOCALE_HEADER, resolveUiLocale } from '@/lib/ui-locale'
import './globals.css'
import './documents.css'

registerBundledLocales()
registerDevLocales()

const geistSans = localFont({
  src: './fonts/GeistVF.woff',
  variable: '--font-geist-sans',
})
const geistMono = localFont({
  src: './fonts/GeistMonoVF.woff',
  variable: '--font-geist-mono',
  preload: false,
})

// Noto Sans instead of Barlow: Barlow has no Cyrillic, and Kazakh needs the extended set.
const barlow = Noto_Sans({
  subsets: ['latin', 'cyrillic', 'cyrillic-ext'],
  variable: '--font-barlow',
  display: 'swap',
  // Only the alphabets a page really shows, and after the code that draws it.
  preload: false,
})

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await serverT()
  return { title: t('appName') }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const { lang } = await serverT()
  const session = await currentSession()
  const me: Me = accountsEnabled()
    ? {
        accounts: true,
        role: session && session.user.role !== 'staff' ? 'owner' : 'staff',
        admin: session?.user.role === 'admin',
        name: session?.user.name ?? '',
        shop: session?.shop.name ?? '',
        trialEnds:
          session && session.user.role !== 'admin' ? (session.shop.trialEndsAt ?? null) : null,
        readOnly: session ? readOnly(session) : false,
      }
    : {
        accounts: false,
        role: 'owner',
        admin: false,
        name: '',
        shop: '',
        trialEnds: null,
        readOnly: false,
      }
  const requested = (await headers()).get(PASCAL_LOCALE_HEADER)
  const locale = requested ? resolveUiLocale(requested) : editorLocale(lang)

  return (
    <html
      className={`${geistSans.variable} ${geistMono.variable} ${barlow.variable}`}
      lang={locale}
    >
      <body className="font-sans">
        <ErrorReports />
        <LangProvider lang={lang}>
          <MeProvider me={me}>{children}</MeProvider>
        </LangProvider>
      </body>
    </html>
  )
}
