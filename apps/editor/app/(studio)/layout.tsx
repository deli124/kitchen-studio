import { headers } from 'next/headers'
import { editorLocale } from '@/lib/kitchen-lang'
import { serverT } from '@/lib/kitchen-server-lang'
import { PASCAL_LOCALE_HEADER, resolveUiLocale } from '@/lib/ui-locale'
import { ClientBootstrap } from './client-bootstrap'

/** Pages that use the 3D editor. Everything outside this folder, above all what customers open, loads without it. */
export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const enableDevDiagnostics =
    process.env.NODE_ENV === 'development' && process.env.PASCAL_DEV_DIAGNOSTICS === '1'
  const requested = (await headers()).get(PASCAL_LOCALE_HEADER)
  const locale = requested ? resolveUiLocale(requested) : editorLocale((await serverT()).lang)
  return (
    <ClientBootstrap enableDevDiagnostics={enableDevDiagnostics} locale={locale}>
      {children}
    </ClientBootstrap>
  )
}
