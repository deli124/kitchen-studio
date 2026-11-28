'use client'

import { formatDate, formatMoney, translate } from '@kitchen/quote/messages'
import { Check, Phone, Star } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { CustomerCrews } from '@/app/api/p/[token]/crews/route'
import { TellThem } from '../kitchen/inbox'
import { useT } from '../kitchen/lang'

const CURRENCY = 'KZT'
type Crew = CustomerCrews['crews'][number]
type Deal = CustomerCrews['deals'][number]

/**
 * On the customer's own page: who can fit the kitchen and renovate, a conversation with each crew
 * the customer writes to, a price both shake on, and a rating once the job is agreed.
 */
export function CrewSection({ token, phone }: { token: string; phone: string }) {
  const { t } = useT()
  const [data, setData] = useState<CustomerCrews | null>(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const url = `/api/p/${token}/crews`
  const load = useCallback(async () => {
    const response = await fetch(url, { cache: 'no-store' }).catch(() => null)
    if (response?.ok) setData((await response.json()) as CustomerCrews)
  }, [url])
  useEffect(() => {
    void load()
    // The crew may have answered while the page was put away.
    window.addEventListener('focus', load)
    const timer = setInterval(load, 60_000)
    return () => {
      window.removeEventListener('focus', load)
      clearInterval(timer)
    }
  }, [load])
  const act = async (body: object) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null)
    setFailed(!response?.ok)
    if (!response?.ok) return false
    setData((await response.json()) as CustomerCrews)
    return true
  }
  if (!data || (data.crews.length === 0 && data.deals.length === 0)) return null
  return (
    <section className="kp-crews" data-testid="kp-crews">
      <h2>{t('m_crews')}</h2>
      <p className="kp-dim">{t('m_crewsHint')}</p>
      {failed && <p role="alert">{t('saveFailed')}</p>}
      <ul>
        {data.crews.map((crew) => {
          const deal = data.deals.find((d) => d.crewId === crew.id)
          const shown = open === crew.id || !!deal
          return (
            <li className="kp-crew" data-crew={crew.name} key={crew.id}>
              <CrewHead crew={crew} />
              {deal ? (
                <Conversation act={act} crew={crew} deal={deal} />
              ) : shown ? (
                <WordForm
                  askPhone={phone}
                  onSend={(word, tel) =>
                    act({ action: 'ask', crewId: crew.id, phone: tel, ...word })
                  }
                />
              ) : (
                <button
                  className="kp-button kp-quiet"
                  onClick={() => setOpen(crew.id)}
                  type="button"
                >
                  {t('m_writeTo')}
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Stars({ value }: { value: number }) {
  return (
    <span aria-label={`${value} / 5`} className="kp-stars" role="img">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star fill={n <= Math.round(value) ? 'currentColor' : 'none'} key={n} size={16} />
      ))}
    </span>
  )
}

function CrewHead({ crew }: { crew: Crew }) {
  const { t } = useT()
  return (
    <div>
      <strong>{crew.name}</strong>
      <span className="kp-dim">
        {' '}
        · {crew.city} ·{' '}
        {crew.stars === null ? (
          t('m_noRating')
        ) : (
          <>
            <Stars value={crew.stars} /> {crew.stars} · {t('m_reviews', { n: crew.ratings })}
          </>
        )}
      </span>
      {crew.services.length > 0 && (
        <p className="kp-dim">{crew.services.map((s) => t(`s_${s}`)).join(' · ')}</p>
      )}
      {crew.about && <p className="kp-about">{crew.about}</p>}
    </div>
  )
}

/** A message, a price, or both. The first one also carries the customer's phone. */
function WordForm({
  onSend,
  askPhone,
}: {
  onSend: (word: { text: string; price: number | null }, phone: string) => Promise<boolean>
  askPhone?: string
}) {
  const { t } = useT()
  const [text, setText] = useState('')
  const [price, setPrice] = useState('')
  const [phone, setPhone] = useState(askPhone ?? '')
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="kp-word"
      onSubmit={async (event) => {
        event.preventDefault()
        setBusy(true)
        const sent = await onSend({ text, price: price === '' ? null : Number(price) }, phone)
        setBusy(false)
        if (sent) {
          setText('')
          setPrice('')
        }
      }}
    >
      <label>
        {t('m_message')}
        <textarea maxLength={600} onChange={(e) => setText(e.target.value)} rows={2} value={text} />
      </label>
      <div className="kp-row">
        <label>
          {t('m_offer')}
          <input
            inputMode="numeric"
            min={0}
            onChange={(e) => setPrice(e.target.value)}
            type="number"
            value={price}
          />
        </label>
        {askPhone !== undefined && (
          <label>
            {t('m_yourPhone')}
            <input
              autoComplete="tel"
              inputMode="tel"
              maxLength={60}
              onChange={(e) => setPhone(e.target.value)}
              type="tel"
              value={phone}
            />
          </label>
        )}
      </div>
      <button className="kp-button" disabled={busy || (!text && price === '')} type="submit">
        {t('m_sendWord')}
      </button>
    </form>
  )
}

/** What the customer can tell the crew by hand: that they wrote, or that they took its price. */
function toldCrew(deal: Deal): string | null {
  const last = deal.messages.at(-1)
  const named = [...deal.messages].reverse().find((m) => m.price !== null)
  const about = {
    c: deal.customerName || deal.customerPhone,
    p: deal.projectName,
    h: deal.shopName,
    u: `${window.location.origin}/partner`,
  }
  if (deal.status === 'agreed' && deal.agreed && named?.from === 'crew')
    return translate('ru', 'n_customerAgreed', {
      ...about,
      m: formatMoney('ru', deal.agreed.price, CURRENCY),
    })
  if (deal.status === 'talking' && last?.from === 'customer')
    return translate('ru', 'n_customerWrote', about)
  return null
}

function Conversation({
  crew,
  deal,
  act,
}: {
  crew: Crew
  deal: Deal
  act: (body: object) => Promise<boolean>
}) {
  const { lang, t } = useT()
  const money = (value: number) => formatMoney(lang, value, CURRENCY)
  // The last price named: the customer can shake on it when it is the crew's.
  const offered = [...deal.messages].reverse().find((m) => m.price !== null)
  const [stars, setStars] = useState(5)
  const [review, setReview] = useState('')
  const tell = toldCrew(deal)
  return (
    <div className="kp-deal">
      <ol className="kp-thread" data-testid="kp-thread">
        {deal.messages.map((message) => (
          <li
            className={message.from === 'customer' ? 'kp-mine' : ''}
            key={`${message.at}${message.from}`}
          >
            <small>
              {message.from === 'customer' ? t('m_you') : crew.name} ·{' '}
              {formatDate(lang, new Date(message.at))}
            </small>
            {message.text}
            {message.price !== null && <b> {money(message.price)}</b>}
          </li>
        ))}
      </ol>
      {tell && (
        <>
          <p className="kp-dim">{t('n_tellHint')}</p>
          <TellThem className="kp-button kp-quiet" phone={crew.phone} text={tell} />
        </>
      )}
      {deal.status === 'talking' && (
        <>
          {offered?.from === 'crew' && (
            <button
              className="kp-button"
              onClick={() => void act({ action: 'agree', dealId: deal.id })}
              type="button"
            >
              <Check size={18} /> {t('m_agreeTo', { p: money(offered.price!) })}
            </button>
          )}
          <WordForm onSend={(word) => act({ action: 'say', dealId: deal.id, ...word })} />
          <button
            className="kp-link"
            onClick={() => void act({ action: 'decline', dealId: deal.id })}
            type="button"
          >
            {t('m_decline')}
          </button>
        </>
      )}
      {deal.status === 'declined' && <p className="kp-dim">{t('m_declined')}</p>}
      {deal.status === 'agreed' && deal.agreed && (
        <>
          <p className="kp-done" data-testid="kp-agreed">
            <Check size={20} />
            <span>{t('m_agreedAt', { p: money(deal.agreed.price) })}</span>
          </p>
          <a className="kp-button kp-quiet" href={`tel:${crew.phone.replace(/[^\d+]/g, '')}`}>
            <Phone size={18} /> {crew.phone}
          </a>
          {deal.rating ? (
            <p className="kp-dim" data-testid="kp-rated">
              {t('m_rated', { n: deal.rating.stars })}
              {deal.rating.text && `: ${deal.rating.text}`}
            </p>
          ) : (
            <form
              className="kp-word"
              onSubmit={(event) => {
                event.preventDefault()
                void act({ action: 'rate', dealId: deal.id, stars, text: review })
              }}
            >
              <strong>{t('m_rate')}</strong>
              <div className="kp-rate">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    aria-label={`${n} / 5`}
                    aria-pressed={stars === n}
                    key={n}
                    onClick={() => setStars(n)}
                    type="button"
                  >
                    <Star fill={n <= stars ? 'currentColor' : 'none'} size={30} />
                  </button>
                ))}
              </div>
              <label>
                {t('m_review')}
                <textarea
                  maxLength={600}
                  onChange={(e) => setReview(e.target.value)}
                  rows={2}
                  value={review}
                />
              </label>
              <button className="kp-button" type="submit">
                {t('m_rate')}
              </button>
            </form>
          )}
        </>
      )}
    </div>
  )
}
