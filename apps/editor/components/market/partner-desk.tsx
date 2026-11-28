'use client'

import { formatDate, formatMoney, type MessageKey, translate } from '@kitchen/quote/messages'
import { Box, Camera, FileText, Plus, Sparkles, Star, Trash2 } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import type { PartnerDesk as Desk } from '@/app/api/market/me/route'
import { PRIMARY_PILL, SECONDARY_PILL } from '@/components/app-shell'
import {
  FreshMark,
  seeInbox,
  TellThem,
  TitleCount,
  useFreshOnArrival,
  useInbox,
} from '../kitchen/inbox'
import { useT } from '../kitchen/lang'
import { FIELD, ProfileFields, type ProfileValue } from './join-form'
import { boxModel, shrinkPhoto } from './photo'
import { SupplierOrders } from './supplier-orders'

const CURRENCY = 'KZT'
const CATEGORIES = [
  'tile',
  'flooring',
  'wallPanel',
  'worktop',
  'front',
  'hardware',
  'sanitary',
  'lighting',
  'furniture',
  'other',
] as const

type Product = Desk['products'][number]
type Deal = Desk['deals'][number]
type Draft = Omit<
  Product,
  'id' | 'partnerId' | 'photo' | 'model' | 'modelBy' | 'createdAt' | 'photoUrl' | 'modelUrl'
>
const EMPTY: Draft = {
  name: '',
  category: 'tile',
  shape: 'surface',
  unit: 'm2',
  price: 0,
  width: 600,
  height: 600,
  depth: 0,
  note: '',
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-border/60 bg-background p-5">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  )
}

/** Where a crew answers customers and a supplier keeps its shelf. */
export function PartnerDesk({ first }: { first: Desk }) {
  const { t } = useT()
  const [desk, setDesk] = useState(first)
  const [failed, setFailed] = useState(false)
  const act = useCallback(async (body: object) => {
    const response = await fetch('/api/market/me', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null)
    if (!response?.ok) {
      setFailed(true)
      return null
    }
    setFailed(false)
    const next = (await response.json()) as Desk & { saved?: string }
    setDesk(next)
    return next
  }, [])
  const reload = useCallback(async () => {
    const response = await fetch('/api/market/me', { cache: 'no-store' }).catch(() => null)
    if (response?.ok) setDesk((await response.json()) as Desk)
  }, [])
  useEffect(() => {
    // A customer may have written while the page was in the background.
    window.addEventListener('focus', reload)
    const timer = setInterval(reload, 60_000)
    return () => {
      window.removeEventListener('focus', reload)
      clearInterval(timer)
    }
  }, [reload])
  const inbox = useInbox()
  // Something new came in: show it now rather than at the next minute.
  const freshKeys = inbox.fresh.map((item) => item.key).join(' ')
  useEffect(() => {
    if (freshKeys) void reload()
  }, [freshKeys, reload])
  const isFresh = useFreshOnArrival()
  const { partner } = desk
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6" data-testid="partner-desk">
      <TitleCount count={inbox.count} />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-semibold text-lg">{partner.name}</h1>
          <p className="text-muted-foreground text-sm">
            {t(`m_kind_${partner.kind}`)} · {partner.city}
            {partner.ratings > 0 && ` · ★ ${partner.stars} (${partner.ratings})`}
          </p>
        </div>
        {inbox.count > 0 && (
          <div className="flex items-center gap-2 text-sm">
            <span
              className="rounded-full bg-amber-400 px-2 py-0.5 font-medium text-black"
              data-testid="desk-fresh"
            >
              {t('n_freshCount', { n: inbox.count })}
            </span>
            <button
              className="text-muted-foreground underline-offset-2 hover:underline"
              onClick={() => seeInbox('all')}
              type="button"
            >
              {t('n_allSeen')}
            </button>
          </div>
        )}
      </header>
      {failed && (
        <p className="text-destructive text-sm" role="alert">
          {t('saveFailed')}
        </p>
      )}
      {partner.kind === 'crew' ? (
        <Card title={t('m_requests')}>
          {desk.deals.length === 0 && (
            <p className="text-muted-foreground text-sm">{t('m_noRequests')}</p>
          )}
          {[...desk.deals]
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .map((deal) => (
              <DealCard
                act={act}
                crew={partner.name}
                deal={deal}
                fresh={isFresh(`deal:${deal.id}`)}
                key={deal.id}
              />
            ))}
        </Card>
      ) : (
        <>
          <SupplierOrders isFresh={isFresh} />
          <Products act={act} products={desk.products} reload={reload} />
        </>
      )}
      {partner.kind === 'crew' && desk.reviews.length > 0 && (
        <Card title={t('m_myReviews')}>
          <ul className="flex flex-col gap-3 text-sm">
            {desk.reviews.map((review) => (
              <li key={review.at}>
                <Stars value={review.stars} /> {review.text}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <ProfileCard act={act} partner={partner} />
    </div>
  )
}

function Stars({ value }: { value: number }) {
  return (
    <span
      aria-label={`${value} / 5`}
      className="inline-flex align-middle text-amber-400"
      role="img"
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <Star className="h-4 w-4" fill={n <= value ? 'currentColor' : 'none'} key={n} />
      ))}
    </span>
  )
}

function ProfileCard({
  partner,
  act,
}: {
  partner: Desk['partner']
  act: (body: object) => Promise<unknown>
}) {
  const { t } = useT()
  const [value, setValue] = useState<ProfileValue>({
    name: partner.name,
    city: partner.city,
    phone: partner.phone,
    about: partner.about,
    services: partner.services,
  })
  const [saved, setSaved] = useState(false)
  return (
    <Card title={t('m_profile')}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (event) => {
          event.preventDefault()
          setSaved(!!(await act({ action: 'profile', profile: value })))
        }}
      >
        <ProfileFields
          kind={partner.kind}
          onChange={(next) => {
            setSaved(false)
            setValue(next)
          }}
          value={value}
        />
        <div className="flex items-center gap-3">
          <button className={PRIMARY_PILL} type="submit">
            {t('save')}
          </button>
          {saved && <span className="text-emerald-400 text-sm">{t('saved')}</span>}
        </div>
      </form>
    </Card>
  )
}

/** Seen once at least half of it has been on screen for a moment. */
function useSeenOnScreen(key: string, fresh: boolean) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const node = ref.current
    if (!fresh || !node) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && document.visibilityState === 'visible')
          timer ??= setTimeout(() => seeInbox([key]), 1500)
        else if (timer) {
          clearTimeout(timer)
          timer = null
        }
      },
      { threshold: 0.5 },
    )
    watch.observe(node)
    return () => {
      watch.disconnect()
      if (timer) clearTimeout(timer)
    }
  }, [key, fresh])
  return ref
}

/** What the crew can tell the customer by hand: its answer, or that it took the customer's price. */
function toldCustomer(deal: Deal, crew: string): string | null {
  const last = deal.messages.at(-1)
  const named = [...deal.messages].reverse().find((m) => m.price !== null)
  const about = {
    c: deal.customerName || translate('ru', 'customer'),
    s: crew,
    p: deal.projectName,
    h: deal.shopName,
  }
  if (deal.status === 'agreed' && deal.agreed && named?.from === 'customer')
    return translate('ru', 'n_crewAgreed', {
      ...about,
      m: formatMoney('ru', deal.agreed.price, CURRENCY),
    })
  if (deal.status === 'talking' && last?.from === 'crew')
    return translate('ru', 'n_crewReply', about)
  return null
}

/** One customer: what was said, and the next word or the handshake. */
function DealCard({
  deal,
  crew,
  fresh,
  act,
}: {
  deal: Deal
  crew: string
  fresh: boolean
  act: (body: object) => Promise<unknown>
}) {
  const { lang, t } = useT()
  const [textValue, setText] = useState('')
  const [price, setPrice] = useState('')
  const money = (value: number) => formatMoney(lang, value, CURRENCY)
  // The last price the customer named is what the crew can shake on.
  const offered = [...deal.messages].reverse().find((m) => m.price !== null)
  const canAgree = deal.status === 'talking' && offered?.from === 'customer'
  const ref = useSeenOnScreen(`deal:${deal.id}`, fresh)
  const tell = toldCustomer(deal, crew)
  return (
    <article
      className="flex flex-col gap-3 rounded-xl border border-border p-4 text-sm"
      data-deal={deal.customerName || deal.projectName}
      data-fresh={fresh ? '1' : undefined}
      ref={ref}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="flex items-center gap-2 font-medium">
          {fresh && <FreshMark />}
          {deal.customerName || '—'}
          {deal.customerPhone && (
            <a
              className="ml-2 font-normal text-muted-foreground underline-offset-2 hover:underline"
              href={`tel:${deal.customerPhone.replace(/[^\d+]/g, '')}`}
            >
              {deal.customerPhone}
            </a>
          )}
        </h3>
        <span className="text-muted-foreground text-xs">
          {t('m_from', { n: deal.projectName, s: deal.shopName || '—' })}
        </span>
      </div>
      <Thread messages={deal.messages} mine="crew" other={deal.customerName || '—'} />
      {tell && (
        <div className="flex flex-col gap-1.5">
          <span className="text-muted-foreground text-xs">{t('n_tellHint')}</span>
          <TellThem className={SECONDARY_PILL} phone={deal.customerPhone} text={tell} />
        </div>
      )}
      {deal.status === 'agreed' && deal.agreed && (
        <p className="rounded-lg bg-emerald-400/10 px-3 py-2 font-medium" data-testid="deal-agreed">
          {t('m_agreedAt', { p: money(deal.agreed.price) })}
          {deal.rating && (
            <span className="ml-2 font-normal">
              <Stars value={deal.rating.stars} /> {deal.rating.text}
            </span>
          )}
        </p>
      )}
      {deal.drawings && (
        <a
          className={`${SECONDARY_PILL} self-start`}
          data-testid="deal-drawings"
          href={`/partner/job/${deal.id}`}
        >
          <FileText className="h-4 w-4" /> {t('m_jobOpen')}
        </a>
      )}
      {deal.status === 'declined' && <p className="text-muted-foreground">{t('m_declined')}</p>}
      {deal.status === 'talking' && (
        <form
          className="flex flex-col gap-2"
          onSubmit={async (event) => {
            event.preventDefault()
            const done = await act({
              action: 'say',
              dealId: deal.id,
              text: textValue,
              price: price === '' ? null : Number(price),
            })
            if (done) {
              setText('')
              setPrice('')
            }
          }}
        >
          <div className="grid grid-cols-[1fr_9rem] gap-2">
            <input
              aria-label={t('m_message')}
              className={FIELD}
              maxLength={600}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('m_message')}
              value={textValue}
            />
            <input
              aria-label={t('m_yourPrice')}
              className={FIELD}
              inputMode="numeric"
              min={0}
              onChange={(e) => setPrice(e.target.value)}
              placeholder={t('m_yourPrice')}
              type="number"
              value={price}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button className={PRIMARY_PILL} disabled={!textValue && price === ''} type="submit">
              {t('m_sendWord')}
            </button>
            {canAgree && offered && (
              <button
                className={SECONDARY_PILL}
                onClick={() => void act({ action: 'agree', dealId: deal.id })}
                type="button"
              >
                {t('m_agreeTo', { p: money(offered.price!) })}
              </button>
            )}
            <button
              className={`${SECONDARY_PILL} text-muted-foreground`}
              onClick={() => void act({ action: 'decline', dealId: deal.id })}
              type="button"
            >
              {t('m_decline')}
            </button>
          </div>
        </form>
      )}
    </article>
  )
}

export function Thread({
  messages,
  mine,
  other,
}: {
  messages: Deal['messages']
  mine: 'crew' | 'customer'
  other: string
}) {
  const { lang, t } = useT()
  return (
    <ol className="flex flex-col gap-1.5" data-testid="thread">
      {messages.map((message) => (
        <li
          className={`max-w-[85%] rounded-xl px-3 py-1.5 ${
            message.from === mine ? 'self-end bg-primary/15' : 'self-start bg-accent'
          }`}
          key={`${message.at}${message.from}`}
        >
          <span className="block text-muted-foreground text-xs">
            {message.from === mine ? t('m_you') : other} · {formatDate(lang, new Date(message.at))}
          </span>
          {message.text}
          {message.price !== null && (
            <b className="ml-1 tabular-nums">{formatMoney(lang, message.price, CURRENCY)}</b>
          )}
        </li>
      ))}
    </ol>
  )
}

/** The supplier's shelf: what it sells, with a photo and, for things that stand in a room, a model. */
function Products({
  products,
  act,
  reload,
}: {
  products: Product[]
  act: (body: object) => Promise<(Desk & { saved?: string }) | null>
  reload: () => Promise<void>
}) {
  const { lang, t } = useT()
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [ai, setAi] = useState(false)
  useEffect(() => {
    void fetch('/api/market/me/file')
      .then((r) => (r.ok ? r.json() : { ai: false }))
      .then((data: { ai: boolean }) => setAi(data.ai))
      .catch(() => {})
  }, [])
  return (
    <Card title={t('m_products')}>
      {!ai && <p className="text-muted-foreground text-xs">{t('m_aiOff')}</p>}
      {products.length === 0 && editing !== 'new' && (
        <p className="text-muted-foreground text-sm">{t('m_noProducts')}</p>
      )}
      <ul className="flex flex-col gap-3">
        {products.map((product) =>
          editing === product.id ? (
            <li key={product.id}>
              <ProductForm
                act={act}
                ai={ai}
                done={() => setEditing(null)}
                product={product}
                reload={reload}
              />
            </li>
          ) : (
            <li
              className="flex gap-3 rounded-xl border border-border p-3 text-sm"
              data-product={product.name}
              key={product.id}
            >
              <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-sidebar">
                {product.photoUrl ? (
                  <img alt="" className="h-full w-full object-cover" src={product.photoUrl} />
                ) : (
                  <Camera className="h-6 w-6 text-muted-foreground" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{product.name}</span>
                <span className="block text-muted-foreground text-xs">
                  {t(`pc_${product.category}`)} ·{' '}
                  {product.shape === 'surface'
                    ? `${product.width} × ${product.height}`
                    : `${product.width} × ${product.height} × ${product.depth}`}{' '}
                  {t('mm')}
                </span>
                <span className="block tabular-nums">
                  {formatMoney(lang, product.price, CURRENCY)} / {t(`u_${product.unit}`)}
                </span>
                {product.modelBy && (
                  <span className="flex items-center gap-1 text-muted-foreground text-xs">
                    <Box className="h-3.5 w-3.5" />
                    {t(product.modelBy === 'ai' ? 'm_modelAi' : 'm_modelBox')}
                  </span>
                )}
              </span>
              <span className="flex shrink-0 flex-col gap-1.5">
                <button
                  className={SECONDARY_PILL}
                  onClick={() => setEditing(product.id)}
                  type="button"
                >
                  {t('m_edit')}
                </button>
                <button
                  aria-label={`${t('remove')}: ${product.name}`}
                  className={`${SECONDARY_PILL} text-destructive`}
                  onClick={() => void act({ action: 'deleteProduct', productId: product.id })}
                  type="button"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </span>
            </li>
          ),
        )}
      </ul>
      {editing === 'new' ? (
        <ProductForm
          act={act}
          ai={ai}
          done={() => setEditing(null)}
          product={null}
          reload={reload}
        />
      ) : (
        <button
          className={`${PRIMARY_PILL} self-start`}
          onClick={() => setEditing('new')}
          type="button"
        >
          <Plus className="h-4 w-4" /> {t('m_addProduct')}
        </button>
      )}
    </Card>
  )
}

function ProductForm({
  product,
  act,
  reload,
  done,
  ai,
}: {
  product: Product | null
  act: (body: object) => Promise<(Desk & { saved?: string }) | null>
  reload: () => Promise<void>
  done: () => void
  ai: boolean
}) {
  const { t } = useT()
  const [draft, setDraft] = useState<Draft>(() =>
    product
      ? {
          name: product.name,
          category: product.category,
          shape: product.shape,
          unit: product.unit,
          price: product.price,
          width: product.width,
          height: product.height,
          depth: product.depth,
          note: product.note,
        }
      : EMPTY,
  )
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const picker = useRef<HTMLInputElement>(null)
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const number = (key: 'price' | 'width' | 'height' | 'depth', label: MessageKey) => (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-muted-foreground text-xs">{t(label)}</span>
      <input
        className={FIELD}
        inputMode="numeric"
        min={0}
        onChange={(e) => set({ [key]: Number(e.target.value) })}
        required
        type="number"
        value={draft[key]}
      />
    </label>
  )
  const upload = (id: string, what: string, body?: Blob) =>
    fetch(`/api/market/me/file?product=${id}&what=${what}`, { method: 'POST', body }).then(
      (response) => response.ok,
      () => false,
    )
  /** Saves the product, then its photo, then a model for a thing that stands in a room. */
  const save = async (withModel: 'ai' | 'box' | null) => {
    setState('busy')
    const saved = await act({
      action: 'product',
      productId: product?.id ?? null,
      product: { ...draft, depth: draft.shape === 'surface' ? 0 : draft.depth },
    })
    const id = saved?.saved
    if (!id) return setState('failed')
    let ok = true
    if (photo) ok = await upload(id, 'photo', photo)
    if (ok && withModel === 'ai') ok = await upload(id, 'ai')
    if (ok && withModel === 'box') {
      const source =
        photo ?? (product?.photoUrl ? await fetch(product.photoUrl).then((r) => r.blob()) : null)
      ok =
        !!source &&
        (await upload(
          id,
          'model&by=box',
          await boxModel(source, draft.width / 1000, draft.height / 1000, draft.depth / 1000),
        ))
    }
    await reload()
    if (ok) done()
    else setState('failed')
  }
  const hasPhoto = !!photo || !!product?.photoUrl
  return (
    <form
      className="flex flex-col gap-3 rounded-xl border border-primary/50 p-4"
      data-testid="product-form"
      onSubmit={(event) => {
        event.preventDefault()
        void save(null)
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted-foreground text-xs">{t('m_name')}</span>
        <input
          className={FIELD}
          maxLength={120}
          minLength={2}
          onChange={(e) => set({ name: e.target.value })}
          required
          value={draft.name}
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground text-xs">{t('m_category')}</span>
          <select
            className={FIELD}
            onChange={(e) => set({ category: e.target.value as Draft['category'] })}
            value={draft.category}
          >
            {CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {t(`pc_${category}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground text-xs">{t('m_shape')}</span>
          <select
            className={FIELD}
            onChange={(e) => {
              const shape = e.target.value as Draft['shape']
              set({ shape, unit: shape === 'surface' ? 'm2' : 'pcs' })
            }}
            value={draft.shape}
          >
            <option value="surface">{t('m_shapeSurface')}</option>
            <option value="object">{t('m_shapeObject')}</option>
          </select>
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {number('width', 'm_sizeW')}
        {number('height', draft.shape === 'surface' ? 'm_sizeL' : 'm_sizeH')}
        {draft.shape === 'object' && number('depth', 'm_sizeD')}
        {number('price', 'm_price')}
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground text-xs">{t('m_unit')}</span>
          <select
            className={FIELD}
            onChange={(e) => set({ unit: e.target.value as Draft['unit'] })}
            value={draft.unit}
          >
            {(['m2', 'm', 'pcs'] as const).map((unit) => (
              <option key={unit} value={unit}>
                {t(`u_${unit}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted-foreground text-xs">{t('m_note')}</span>
        <input
          className={FIELD}
          maxLength={600}
          onChange={(e) => set({ note: e.target.value })}
          value={draft.note}
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <input
          accept="image/*"
          className="sr-only"
          onChange={async (event) => {
            const chosen = event.target.files?.[0]
            if (chosen) setPhoto(await shrinkPhoto(chosen).catch(() => null))
          }}
          ref={picker}
          type="file"
        />
        <button className={SECONDARY_PILL} onClick={() => picker.current?.click()} type="button">
          <Camera className="h-4 w-4" /> {t('m_uploadPhoto')}
        </button>
        {photo && (
          <img
            alt={t('m_photo')}
            className="h-14 w-14 rounded-lg object-cover"
            data-testid="photo-chosen"
            src={URL.createObjectURL(photo)}
          />
        )}
      </div>
      {state === 'failed' && (
        <p className="text-destructive text-sm" role="alert">
          {t('saveFailed')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button className={PRIMARY_PILL} disabled={state === 'busy'} type="submit">
          {state === 'busy' ? t('m_working') : t('save')}
        </button>
        {draft.shape === 'object' && hasPhoto && (
          <button
            className={SECONDARY_PILL}
            disabled={state === 'busy'}
            onClick={() => void save(ai ? 'ai' : 'box')}
            type="button"
          >
            {ai ? <Sparkles className="h-4 w-4" /> : <Box className="h-4 w-4" />}
            {t(ai ? 'm_makeAi' : 'm_makeBox')}
          </button>
        )}
        <button className={SECONDARY_PILL} onClick={done} type="button">
          {t('cancel')}
        </button>
      </div>
    </form>
  )
}
