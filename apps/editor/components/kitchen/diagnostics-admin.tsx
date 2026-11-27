import { formatDate, type Lang, type MessageKey, translate } from '@kitchen/quote/messages'
import type { ReactNode } from 'react'
import { recentErrors, recentFeedback, recentSteps, STEPS } from '@/lib/diagnostics'

const TABLE = 'w-full min-w-[36rem] border-collapse text-left text-sm'
const HEAD = 'border-border/60 border-b px-2 py-1.5 font-normal text-muted-foreground text-xs'
const CELL = 'border-border/30 border-b px-2 py-1.5 align-top'

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-semibold text-base">{title}</h2>
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
      <div className="overflow-x-auto rounded-xl border border-border/60 bg-background p-2">
        {children}
      </div>
    </section>
  )
}

/**
 * What broke, how far shops get, and what people wrote: the platform administrator's view of how
 * the app is doing. Read on the server; nothing here is a shop's design or its customers.
 */
export async function DiagnosticsAdmin({ lang, accounts }: { lang: Lang; accounts: boolean }) {
  const t = (key: MessageKey, values?: Record<string, string | number>) =>
    translate(lang, key, values)
  const [errors, steps, feedback] = await Promise.all([
    recentErrors(100),
    recentSteps(14),
    recentFeedback(100),
  ])
  const shopName = (shop: string) => shop || t(accounts ? 'b_noShop' : 'b_thisComputer')
  const time = (at: string) =>
    `${formatDate(lang, new Date(at))} ${new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Almaty',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(at))}`
  const page = (path: string) => (path === '/p/…' ? t('b_customerPage') : path)
  return (
    <div className="mt-10 flex flex-col gap-8" data-testid="diagnostics">
      <Section hint={t('b_stepsHint')} title={t('b_stepsTitle')}>
        {steps.length === 0 ? (
          <p className="p-2 text-muted-foreground text-sm">{t('b_stepsNone')}</p>
        ) : (
          <table className={TABLE} data-testid="steps-table">
            <thead>
              <tr>
                <th className={HEAD}>{t('b_colDay')}</th>
                <th className={HEAD}>{t('b_colShop')}</th>
                {STEPS.map((step) => (
                  <th className={`${HEAD} text-right`} key={step}>
                    {t(`b_step_${step}` as MessageKey)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {steps.map((row) => (
                <tr key={`${row.day}:${row.shop}`}>
                  <td className={`${CELL} whitespace-nowrap`}>
                    {formatDate(lang, new Date(`${row.day}T12:00:00+05:00`))}
                  </td>
                  <td className={`${CELL} whitespace-nowrap`}>{shopName(row.shop)}</td>
                  {STEPS.map((step) => (
                    <td
                      className={`${CELL} text-right tabular-nums ${row[step] === 0 ? 'text-muted-foreground/50' : ''}`}
                      data-step={step}
                      key={step}
                    >
                      {row[step]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section hint={t('b_errorsHint')} title={t('b_errorsTitle')}>
        {errors.length === 0 ? (
          <p className="p-2 text-muted-foreground text-sm">{t('b_errorsNone')}</p>
        ) : (
          <table className={TABLE} data-testid="errors-table">
            <thead>
              <tr>
                <th className={HEAD}>{t('b_colTime')}</th>
                <th className={HEAD}>{t('b_colShop')}</th>
                <th className={HEAD}>{t('b_colPage')}</th>
                <th className={HEAD}>{t('b_colBrowser')}</th>
                <th className={HEAD}>{t('b_colError')}</th>
              </tr>
            </thead>
            <tbody>
              {errors.map((error, index) => (
                <tr key={`${error.at}:${index}`}>
                  <td className={`${CELL} whitespace-nowrap tabular-nums`}>{time(error.at)}</td>
                  <td className={`${CELL} whitespace-nowrap`}>{shopName(error.shop)}</td>
                  <td className={`${CELL} break-all`}>{page(error.page)}</td>
                  <td className={`${CELL} whitespace-nowrap`}>{error.browser}</td>
                  <td className={`${CELL} max-w-md`}>
                    <span className="mr-1 rounded bg-accent px-1 text-xs">
                      {t(`b_kind_${error.kind}` as MessageKey)}
                    </span>
                    <span className="break-words">{error.message}</span>
                    {error.stack && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-muted-foreground text-xs">
                          {t('b_stack')}
                        </summary>
                        <pre className="mt-1 whitespace-pre-wrap break-all text-[11px] text-muted-foreground">
                          {error.stack}
                        </pre>
                      </details>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title={t('b_feedbackTitle')}>
        {feedback.length === 0 ? (
          <p className="p-2 text-muted-foreground text-sm">{t('b_feedbackNone')}</p>
        ) : (
          <table className={TABLE} data-testid="feedback-table">
            <thead>
              <tr>
                <th className={HEAD}>{t('b_colTime')}</th>
                <th className={HEAD}>{t('b_colShop')}</th>
                <th className={HEAD}>{t('b_colWho')}</th>
                <th className={HEAD}>{t('b_colText')}</th>
              </tr>
            </thead>
            <tbody>
              {feedback.map((entry, index) => (
                <tr key={`${entry.at}:${index}`}>
                  <td className={`${CELL} whitespace-nowrap tabular-nums`}>{time(entry.at)}</td>
                  <td className={`${CELL} whitespace-nowrap`}>{shopName(entry.shop)}</td>
                  <td className={CELL}>{entry.who || '—'}</td>
                  <td className={`${CELL} max-w-md`}>
                    <p className="whitespace-pre-wrap break-words">{entry.text}</p>
                    {entry.page && (
                      <p className="mt-0.5 break-all text-muted-foreground text-xs">
                        {page(entry.page)}
                      </p>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </div>
  )
}
