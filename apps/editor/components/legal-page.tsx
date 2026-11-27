import { formatDate } from '@kitchen/quote/messages'
import Link from 'next/link'
import { AppShell, PascalLogo } from '@/components/app-shell'
import { LangPicker } from '@/components/kitchen/lang'
import { serverT } from '@/lib/kitchen-server-lang'
import { LEGAL_UPDATED, type LegalDoc } from '@/lib/legal-text'

/** A document anyone can read, signed in or not, in the language the rest of the app shows. */
export async function LegalPage({
  docs,
  other,
}: {
  docs: Record<string, LegalDoc>
  other: 'terms' | 'privacy'
}) {
  const { lang, t } = await serverT()
  const doc = docs[lang]!
  return (
    <AppShell>
      <header className="flex h-14 items-center justify-between gap-3 border-border/50 border-b px-4 sm:px-6">
        <Link href="/">
          <PascalLogo />
        </Link>
        <LangPicker />
      </header>
      <main className="mx-auto max-w-2xl px-4 pt-6 pb-16 sm:px-6">
        <p
          className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 font-semibold text-amber-300 text-sm"
          data-testid="legal-draft"
          role="note"
        >
          {t('b_legalDraft')}
        </p>
        <h1 className="mt-6 font-semibold text-2xl">{doc.title}</h1>
        <p className="mt-1 text-muted-foreground text-xs">
          {t('b_legalUpdated', {
            d: formatDate(lang, new Date(`${LEGAL_UPDATED}T12:00:00+05:00`)),
          })}
        </p>
        <p className="mt-4 text-sm leading-relaxed">{doc.intro}</p>
        {doc.sections.map((section) => (
          <section className="mt-6" key={section.heading}>
            <h2 className="font-semibold text-base">{section.heading}</h2>
            <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-sm leading-relaxed">
              {section.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        ))}
        <p className="mt-10 flex flex-wrap gap-4 text-muted-foreground text-sm">
          <Link className="underline-offset-2 hover:underline" href={`/${other}`}>
            {t(other === 'terms' ? 'b_terms' : 'b_privacy')}
          </Link>
          <Link className="underline-offset-2 hover:underline" href="/login">
            {t('signIn')}
          </Link>
        </p>
      </main>
    </AppShell>
  )
}
