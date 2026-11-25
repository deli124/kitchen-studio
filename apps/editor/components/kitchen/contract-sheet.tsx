'use client'

import { contractClauses } from '@kitchen/quote/contract'
import { formatDate, formatMoney, formatQty, type MessageKey } from '@kitchen/quote/messages'
import type { PriceBook, ProjectOptions } from '@kitchen/quote/price-book'
import { Printer } from 'lucide-react'
import type { PromisedProposal } from '@/lib/proposal-store'
import { LangPicker, useT } from './lang'

const BLANK = '______________________'

export function ContractSheet({
  id,
  company,
  terms,
  customer,
  promised,
  today,
}: {
  id: string
  company: PriceBook['company']
  terms: PriceBook['contract']
  customer: ProjectOptions['customer']
  promised: PromisedProposal | null
  today: string
}) {
  const { lang, t } = useT()
  if (!promised)
    return (
      <div className="ks-doc">
        <div className="ks-toolbar">
          <LangPicker className="ks-light" />
          <span className="ks-error">{t('contractNeedsProposal')}</span>
        </div>
      </div>
    )
  const { proposal } = promised
  const money = (value: number) => formatMoney(lang, value, proposal.currency)
  const date = new Date(today)
  const prepay = Math.round((proposal.total * terms.prepayPercent) / 100)
  const number = `${date.getUTCFullYear()}-${id.slice(0, 6).toUpperCase()}-${promised.version}`
  const buyer = promised.acceptedBy?.name || customer.name || proposal.customerName || BLANK
  const phone = customer.phone || promised.acceptedBy?.phone || ''
  const clauses = contractClauses(lang, {
    proposal: { version: promised.version, date: formatDate(lang, new Date(promised.createdAt)) },
    total: money(proposal.total),
    prepay: money(prepay),
    rest: money(proposal.total - prepay),
    prepayPercent: terms.prepayPercent,
    days: terms.days,
    warrantyMonths: terms.warrantyMonths,
  })
  const groups = [...new Set(proposal.lines.map((line) => line.group))]
  const missing = [
    !company.name && 'companyName',
    !terms.bin && 'bin',
    !customer.address && 'address',
  ]
    .filter((key): key is string => !!key)
    .map((key) => t(key as MessageKey))
  return (
    <div className="ks-doc">
      <div className="ks-toolbar">
        <LangPicker className="ks-light" />
        <button onClick={() => window.print()} type="button">
          <Printer size={16} /> {t('printPdf')}
        </button>
        <span>{t('contractLawyer')}</span>
        {missing.length > 0 && (
          <span className="ks-error">{t('contractMissing', { n: missing.join(', ') })}</span>
        )}
      </div>
      <article className="ks-page ks-contract">
        {proposal.isSample && <div className="ks-sample">{t('sampleMark')}</div>}
        <h1>
          {t('contractTitle')} {number}
        </h1>
        <p className="ks-between">
          <span>{terms.city || BLANK}</span>
          <span>{formatDate(lang, date)}</span>
        </p>
        <p>
          {t('contractParties', {
            shop: company.name || BLANK,
            bin: terms.bin || BLANK,
            signer: terms.signer || BLANK,
            buyer,
          })}
        </p>
        <ol>
          {clauses.map((clause) => (
            <li key={clause.title}>
              <h2>{clause.title}</h2>
              <ol>
                {clause.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ol>
            </li>
          ))}
          {terms.extra.trim() && (
            <li>
              <h2>{t('contractExtra')}</h2>
              <p className="ks-note">{terms.extra}</p>
            </li>
          )}
        </ol>
        <div className="ks-sign">
          <div>
            <h2>{t('contractShop')}</h2>
            <p>{company.name || BLANK}</p>
            <p>
              {t('bin')}: {terms.bin || BLANK}
            </p>
            <p>{company.address}</p>
            <p>{company.phone}</p>
            <p className="ks-note">{terms.bank}</p>
            <p className="ks-line">{t('signature')}</p>
          </div>
          <div>
            <h2>{t('contractBuyer')}</h2>
            <p>{buyer}</p>
            <p>
              {t('iin')}: {BLANK}
            </p>
            <p>{customer.address || BLANK}</p>
            <p>{phone}</p>
            <p className="ks-line">{t('signature')}</p>
          </div>
        </div>
      </article>
      <article className="ks-page ks-contract ks-annex">
        <h1>{t('contractAnnex', { n: number })}</h1>
        <p>{proposal.projectName}</p>
        <table>
          <thead>
            <tr>
              <th>{t('item')}</th>
              <th className="ks-num">{t('size')}</th>
            </tr>
          </thead>
          <tbody>
            {proposal.modules
              .filter((m) => m.role !== 'filler')
              .map((m) => (
                <tr key={m.label}>
                  <td>
                    {m.label}
                    {m.appliances.length > 0 &&
                      ` · ${m.appliances.map((a) => t(`a_${a}` as MessageKey)).join(', ')}`}
                  </td>
                  <td className="ks-num">
                    {Math.round(m.width)} × {Math.round(m.depth)} × {Math.round(m.height)}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        {proposal.finishes.length > 0 && (
          <p className="ks-note">
            {proposal.finishes.map((f) => `${t(`t_${f.target}`)}: ${f.names[lang]}`).join('\n')}
          </p>
        )}
        {proposal.detail !== 'total' && (
          <table>
            <tbody>
              {groups.map((group) => {
                const lines = proposal.lines.filter((line) => line.group === group)
                return [
                  <tr className="ks-group" key={group}>
                    <td colSpan={2}>{t(`g_${group}`)}</td>
                    <td className="ks-num">{money(lines.reduce((s, l) => s + l.price, 0))}</td>
                  </tr>,
                  ...(proposal.detail === 'lines'
                    ? lines.map((line) => (
                        <tr key={`${group}${line.key}${line.qty}`}>
                          <td>
                            {t(`l_${line.key}` as MessageKey)}
                            {line.names ? `: ${line.names[lang]}` : ''}
                          </td>
                          <td className="ks-num">
                            {formatQty(lang, line.qty)} {t(`u_${line.unit}`)}
                          </td>
                          <td className="ks-num">{money(line.price)}</td>
                        </tr>
                      ))
                    : []),
                ]
              })}
            </tbody>
          </table>
        )}
        <dl className="ks-totals">
          {proposal.discount > 0 && (
            <div>
              <dt>{t('discount')}</dt>
              <dd>{money(-proposal.discount)}</dd>
            </div>
          )}
          <div className="ks-grand">
            <dt>{t('total')}</dt>
            <dd>{money(proposal.total)}</dd>
          </div>
        </dl>
        {proposal.note && <p className="ks-note">{proposal.note}</p>}
        <div className="ks-sign">
          <p className="ks-line">{t('contractShop')}</p>
          <p className="ks-line">{t('contractBuyer')}</p>
        </div>
      </article>
    </div>
  )
}
