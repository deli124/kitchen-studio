'use client'

import { formatDate, formatMoney, formatQty, type MessageKey } from '@kitchen/quote/messages'
import { Box, Check, MessageCircle, Phone } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { CustomerProposal } from '@/lib/proposal-store'
import { CrewSection } from '../market/crew-section'
import { LangPicker, useT } from './lang'
import { isPanorama, PanoViewer, useTourWords } from './pano-viewer'
import { TourViewer } from './tour-viewer'

/** What a customer sees on a phone: no account, nothing to install. */
export function ProposalView({
  token,
  proposal,
  chat,
}: {
  token: string
  proposal: CustomerProposal
  chat: string | null
}) {
  const { lang, t } = useT()
  const [image, setImage] = useState(0)
  /** Which pictures are a full turn of a room, known once each has loaded. */
  const [turns, setTurns] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    // Measured here and not in the pictures' own load events: a picture the server sent with the
    // page has often loaded before the page comes alive, and its event is gone by then.
    let live = true
    for (const src of proposal.images) {
      const probe = new Image()
      probe.onload = () => {
        if (live && isPanorama(probe.naturalWidth, probe.naturalHeight))
          setTurns((known) => new Set(known).add(src))
      }
      probe.src = src
    }
    return () => {
      live = false
    }
  }, [proposal.images])
  const [accepted, setAccepted] = useState(proposal.accepted)
  const p = proposal

  useEffect(() => {
    // Counted here and not on the server, so a messenger fetching a preview is not a visit.
    if (window.location.hash !== '#shop')
      void fetch(`/api/p/${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"view":true}',
      }).catch(() => {})
  }, [token])

  const words = useTourWords()
  // Panoramas that know their room make a walk through the home; the rest stay ordinary pictures.
  const stops = useMemo(
    () =>
      proposal.images.flatMap((src, index) => {
        const scene = proposal.scenes[index]
        return scene ? [{ src, ...scene }] : []
      }),
    [proposal.images, proposal.scenes],
  )
  const stills = useMemo(
    () => proposal.images.filter((_, index) => !proposal.scenes[index]),
    [proposal.images, proposal.scenes],
  )
  const money = (value: number) => formatMoney(lang, value, p.currency)
  const company = p.company.name || t('appName')
  return (
    <main className="kp">
      {p.isSample && <div className="kp-sample">{t('sampleMark')}</div>}
      <header className="kp-head">
        <strong>{company}</strong>
        <LangPicker className="ks-light" />
      </header>
      {stops.length > 0 && (
        <section aria-label={t('tourTitle')} className="kp-gallery" data-testid="kp-tour">
          <TourViewer
            className="kp-turn-view"
            label={t('tourTitle')}
            plan={p.plan}
            stops={stops}
            words={words}
          />
          {stops.length > 1 && <p className="kp-tour-hint">{t('tourHint')}</p>}
        </section>
      )}
      {stills.length > 0 && (
        <section aria-label={t('pictures')} className="kp-gallery">
          {turns.has(stills[image]!) ? (
            <div className="kp-turn">
              <PanoViewer
                className="kp-turn-view"
                label={`${t('yourProject')} ${image + 1}`}
                src={stills[image]!}
              />
              <span>360° · {t('panoLook')}</span>
            </div>
          ) : (
            <img
              alt={`${t('yourProject')} ${image + 1}`}
              data-testid="kp-picture"
              src={stills[image]}
            />
          )}
          {stills.length > 1 && (
            <div className="kp-thumbs">
              {stills.map((src, index) => (
                <button
                  aria-label={`${t('pictures')} ${index + 1}`}
                  aria-pressed={index === image}
                  key={src}
                  onClick={() => setImage(index)}
                  type="button"
                >
                  <img alt="" src={src} />
                  {turns.has(src) && <i>360°</i>}
                </button>
              ))}
            </div>
          )}
        </section>
      )}
      <section className="kp-title">
        <h1>{p.projectName}</h1>
        {p.customerName && <p>{t('forCustomer', { n: p.customerName })}</p>}
        <p className="kp-dim">
          {t('version', { n: p.version })} · {formatDate(lang, new Date(p.createdAt))}
        </p>
      </section>
      <section className="kp-price">
        <div className="kp-total" data-testid="kp-total">
          {money(p.total)}
        </div>
        {p.discount > 0 && (
          <div className="kp-dim">
            <s>{money(Math.round(p.subtotal * (1 + p.vatPercent / 100)))}</s> −
            {formatQty(lang, p.discountPercent)}%
          </div>
        )}
        {p.vat > 0 && (
          <div className="kp-dim">
            {t('vatIncluded', { n: formatQty(lang, p.vatPercent) })}: {money(p.vat)}
          </div>
        )}
        <div className="kp-dim">
          {t('validUntil')}: {formatDate(lang, new Date(p.validUntil))}
        </div>
      </section>
      {p.ar && (
        <a className="kp-button kp-quiet" href={p.ar}>
          <Box size={18} /> {t('see3d')}
        </a>
      )}
      <section>
        <h2>{t('included')}</h2>
        <p>{t('cabinetsCount', { n: p.cabinets })}</p>
        {p.finishes.length > 0 && (
          <ul className="kp-finishes">
            {p.finishes.map((finish) => (
              <li key={`${finish.target}${finish.names.en}`}>
                <span
                  className="kp-swatch"
                  style={{
                    backgroundColor: finish.color ?? undefined,
                    backgroundImage: finish.image ? `url(${finish.image})` : undefined,
                  }}
                />
                <span>
                  <small>{t(`t_${finish.target}`)}</small>
                  {finish.names[lang]}
                </span>
              </li>
            ))}
          </ul>
        )}
        {p.groups.length > 0 && (
          <dl className="kp-lines">
            {p.groups.map(({ group, price }) => (
              <div key={group}>
                <dt>
                  <b>{t(`g_${group}` as MessageKey)}</b>
                </dt>
                <dd>{money(price)}</dd>
                {p.lines
                  .filter((line) => line.group === group)
                  .map((line, index) => (
                    <div className="kp-line" key={`${line.key}${index}`}>
                      <dt>
                        {t(`l_${line.key}` as MessageKey)}
                        {line.names ? `: ${line.names[lang]}` : ''}
                        <small>
                          {formatQty(lang, line.qty)} {t(`u_${line.unit}`)}
                        </small>
                      </dt>
                      <dd>{money(line.price)}</dd>
                    </div>
                  ))}
              </div>
            ))}
          </dl>
        )}
        {p.tiers.length > 0 && (
          <div data-testid="kp-tiers">
            <h2>{t('tiers')}</h2>
            <dl className="kp-lines">
              {p.tiers.map((tier) => (
                <div key={tier.id}>
                  <dt>
                    <b>{t(`tier_${tier.id}`)}</b>
                    {tier.chosen ? ` (${t('tierThis')})` : ''}
                    <small>
                      {[
                        tier.front?.[lang],
                        tier.worktop?.[lang],
                        t(tier.metalDrawers ? 'drawerMetal' : 'drawerBox'),
                      ]
                        .filter(Boolean)
                        .join('; ')}
                    </small>
                  </dt>
                  <dd>{money(tier.total)}</dd>
                </div>
              ))}
            </dl>
            <p className="kp-dim">{t('tiersAsk')}</p>
          </div>
        )}
        {p.appliances.length > 0 && (
          <p className="kp-dim">
            {t('appliancesExcluded')}{' '}
            {p.appliances
              .map((a) => `${t(`a_${a.kind}` as MessageKey)}${a.count > 1 ? ` ×${a.count}` : ''}`)
              .join(', ')}
          </p>
        )}
        {p.note && <p className="kp-note">{p.note}</p>}
      </section>
      <section className="kp-answer">
        {accepted ? (
          <p className="kp-done" data-testid="kp-accepted">
            <Check size={20} />
            <span>
              {t('acceptedThanks')}
              <small>
                {t('acceptedBy', { n: accepted.name, d: formatDate(lang, new Date(accepted.at)) })}
              </small>
            </span>
          </p>
        ) : p.state === 'open' ? (
          <AcceptForm
            name={p.customerName}
            onAccepted={(name) => setAccepted({ at: new Date().toISOString(), name })}
            token={token}
          />
        ) : (
          <p className="kp-done">
            {t(p.state === 'replaced' ? 'proposalReplaced' : 'proposalExpired')}
          </p>
        )}
        <div className="kp-contact">
          {chat && (
            <a className="kp-button kp-quiet" href={chat} rel="noreferrer" target="_blank">
              <MessageCircle size={18} /> {t('ask')}
            </a>
          )}
          {p.phone && (
            <a className="kp-button kp-quiet" href={`tel:${p.phone.replace(/[^\d+]/g, '')}`}>
              <Phone size={18} /> {p.phone}
            </a>
          )}
        </div>
        {p.company.address && <p className="kp-dim">{p.company.address}</p>}
      </section>
      <CrewSection phone="" token={token} />
    </main>
  )
}

function AcceptForm({
  token,
  name,
  onAccepted,
}: {
  token: string
  name: string
  onAccepted: (name: string) => void
}) {
  const { t } = useT()
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'closed'>('idle')
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const who = String(form.get('name')).trim()
        setState('busy')
        const response = await fetch(`/api/p/${token}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: who,
            phone: String(form.get('phone')).trim(),
            agreed: true,
          }),
        }).catch(() => null)
        if (response?.ok) onAccepted(who)
        else setState(response && [404, 409].includes(response.status) ? 'closed' : 'failed')
      }}
    >
      <label>
        {t('customerName')}
        <input
          autoComplete="name"
          defaultValue={name}
          maxLength={120}
          minLength={2}
          name="name"
          required
        />
      </label>
      <label>
        {t('phone')}
        <input autoComplete="tel" inputMode="tel" maxLength={60} name="phone" type="tel" />
      </label>
      <label className="kp-check">
        <input name="agreed" required type="checkbox" /> {t('acceptCheck')}
      </label>
      <button className="kp-button" disabled={state === 'busy' || state === 'closed'} type="submit">
        {t('accept')}
      </button>
      <p className="kp-dim">{t('acceptHint')}</p>
      {(state === 'failed' || state === 'closed') && (
        <p role="alert">{t(state === 'failed' ? 'saveFailed' : 'proposalGone')}</p>
      )}
    </form>
  )
}
