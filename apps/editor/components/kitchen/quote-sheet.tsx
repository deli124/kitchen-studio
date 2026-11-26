'use client'

import {
  type ApplianceKind,
  finishesInUse,
  finishName,
  formatDate,
  formatMoney,
  formatQty,
  type MessageKey,
  tierOf,
  tierQuotes,
} from '@kitchen/quote'
import { Printer } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { useMemo } from 'react'
import type { KitchenProject } from '@/lib/kitchen-project'
import { LangPicker, useT } from './lang'
import { useClientQuote } from './use-client-quote'

export function QuoteSheet({ project, today }: { project: KitchenProject; today: string }) {
  const { lang, t } = useT()
  const { quote, error } = useClientQuote(project)
  const { book, options } = project
  // Asked for from the quote panel: the same kitchen in three sets of materials.
  const wantTiers = useSearchParams().get('tiers') === '1'
  const tiers = useMemo(
    () =>
      wantTiers && quote ? tierQuotes(project.graph, book, options, quote, project.surfaces) : [],
    [wantTiers, quote, project.graph, book, options, project.surfaces],
  )
  if (error) return <p className="p-8 text-red-700">{error}</p>
  if (!quote) return <p className="p-8">{t('loading')}</p>
  const money = (value: number) => formatMoney(lang, value, book.currency)
  const date = new Date(today)
  const until = new Date(date.getTime() + book.validDays * 86_400_000)
  const number = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}-${project.id.slice(0, 6).toUpperCase()}`
  const groups = ['boards', 'fronts', 'worktop', 'hardware', 'services', 'works'] as const
  const appliances = (Object.entries(quote.takeoff.appliances) as [ApplianceKind, number][]).filter(
    ([kind, count]) => count > 0 && kind !== 'pullOutPantry',
  )
  const material = (key: string, id: string | undefined) =>
    (key === 'worktop' ? book.worktops : book.fronts).find((m) => m.id === id)?.names[lang]

  const decor = (['frontLower', 'frontUpper', 'worktop', 'handle'] as const)
    .map((target) => {
      const names = finishesInUse(project.graph, target)
        .slice(0, 3)
        .map((ref) => finishName(ref, lang))
        .filter(Boolean)
      const shown =
        target === 'worktop'
          ? quote.takeoff.slabs.length > 0
          : target === 'frontUpper'
            ? quote.takeoff.modules.some((m) => m.role === 'wall')
            : true
      return names.length > 0 && shown ? `${t(`t_${target}`)}: ${names.join(', ')}` : null
    })
    .filter(Boolean)

  return (
    <div className="ks-doc">
      <div className="ks-toolbar">
        <LangPicker className="ks-light" />
        <button disabled={quote.hasErrors} onClick={() => window.print()} type="button">
          <Printer size={16} /> {t('printPdf')}
        </button>
        {quote.hasErrors && <span className="ks-error">{t('blocked')}</span>}
      </div>
      <article className="ks-page">
        {book.isSample && <div className="ks-sample">{t('sampleMark')}</div>}
        <header>
          <div>
            <strong className="ks-company">{book.company.name || t('appName')}</strong>
            <div>{book.company.phone}</div>
            <div>{book.company.address}</div>
          </div>
          <div className="ks-right">
            <h1>{t('quoteTitle')}</h1>
            <div>
              {t('quoteNo')} {number}
            </div>
            <div>
              {t('date')}: {formatDate(lang, date)}
            </div>
            <div>
              {t('validUntil')}: {formatDate(lang, until)}
            </div>
          </div>
        </header>
        <section className="ks-customer">
          <div>
            <b>{project.name}</b>
          </div>
          {options.customer.name && (
            <div>
              {t('customer')}: {options.customer.name}
            </div>
          )}
          {options.customer.phone && (
            <div>
              {t('phone')}: {options.customer.phone}
            </div>
          )}
          {options.customer.address && (
            <div>
              {t('address')}: {options.customer.address}
            </div>
          )}
        </section>
        <table>
          <thead>
            <tr>
              <th>{t('item')}</th>
              <th className="ks-num">{t('qty')}</th>
              <th className="ks-num">{t('amount')}</th>
            </tr>
          </thead>
          {groups.map((group) => {
            const lines = quote.lines.filter((l) => l.group === group)
            if (lines.length === 0) return null
            return (
              <tbody key={group}>
                <tr className="ks-group">
                  <td colSpan={2}>{t(`g_${group}`)}</td>
                  <td className="ks-num">{money(lines.reduce((s, l) => s + l.price, 0))}</td>
                </tr>
                {lines.map((line) => (
                  <tr key={line.id}>
                    <td>
                      {t(`l_${line.key}` as MessageKey)}
                      {line.thickness ? ` ${line.thickness} ${t('mm')}` : ''}
                      {line.name ? `: ${line.name}` : ''}
                      {line.materialId ? `: ${material(line.key, line.materialId) ?? ''}` : ''}
                      {line.rooms ? ` (${line.rooms.join(', ')})` : ''}
                      {book.brands[line.key] ? ` (${book.brands[line.key]})` : ''}
                    </td>
                    <td className="ks-num">
                      {formatQty(lang, line.qty)} {t(`u_${line.unit}`)}
                    </td>
                    <td className="ks-num">{money(line.price)}</td>
                  </tr>
                ))}
              </tbody>
            )
          })}
        </table>
        <dl className="ks-totals">
          {quote.discount > 0 && (
            <>
              <div>
                <dt>{t('subtotal')}</dt>
                <dd>{money(quote.subtotal)}</dd>
              </div>
              <div>
                <dt>
                  {t('discount')} {formatQty(lang, options.discountPercent)}%
                </dt>
                <dd>{money(-quote.discount)}</dd>
              </div>
            </>
          )}
          <div className="ks-grand">
            <dt>{t('total')}</dt>
            <dd data-testid="sheet-total">{money(quote.total)}</dd>
          </div>
          {quote.vat > 0 && (
            <div>
              <dt>{t('vatIncluded', { n: formatQty(lang, book.vatPercent) })}</dt>
              <dd>{money(quote.vat)}</dd>
            </div>
          )}
        </dl>
        {tiers.length > 0 && (
          <section className="ks-schedule" data-testid="sheet-tiers">
            <h2>{t('tiers')}</h2>
            <table>
              <tbody>
                {tiers.map(({ tier, quote: own }) => (
                  <tr key={tier.id}>
                    <td>
                      <b>{t(`tier_${tier.id}`)}</b>
                      {tierOf(book, options) === tier.id ? ` (${t('tierChosen')})` : ''}
                    </td>
                    <td>
                      {[
                        material('front', tier.frontId),
                        material('worktop', tier.worktopId),
                        t(tier.drawerSystem === 'metal' ? 'drawerMetal' : 'drawerBox'),
                      ]
                        .filter(Boolean)
                        .join('; ')}
                    </td>
                    <td className="ks-num">{money(own.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        {decor.length > 0 && (
          <p className="ks-note">
            {t('decor')}. {decor.join('; ')}
          </p>
        )}
        {appliances.length > 0 && (
          <p className="ks-note">
            {t('appliancesExcluded')}{' '}
            {appliances
              .map(([kind, count]) => `${t(`a_${kind}`)}${count > 1 ? ` ×${count}` : ''}`)
              .join(', ')}
          </p>
        )}
        {options.note && <p className="ks-note">{options.note}</p>}
        <section className="ks-schedule">
          <h2>{t('plan')}</h2>
          <table>
            <tbody>
              {quote.takeoff.modules.map((m) => (
                <tr key={m.id}>
                  <td>{m.label}</td>
                  {quote.takeoff.modules.some((x) => x.room) && <td>{m.room ?? ''}</td>}
                  <td>
                    {t(`r_${m.role}`)}
                    {m.appliances.length > 0
                      ? ` (${m.appliances.map((a) => t(`a_${a}`)).join(', ')})`
                      : ''}
                  </td>
                  <td className="ks-num">
                    {m.width} × {m.depth} × {m.height} {t('mm')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <footer>
          <span>{t('signature')}: ______________________</span>
          <span>{t('customer')}: ______________________</span>
        </footer>
      </article>
    </div>
  )
}
