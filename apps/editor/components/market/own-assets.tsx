'use client'

import { formatMoney } from '@kitchen/quote/messages'
import { toLibraryMaterialRef } from '@pascal-app/core'
import { Box, RotateCw, Trash2, Upload } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CatalogProduct } from '@/lib/market'
import { CLOSED_KINDS, modelGlb, modelKind, type ReadModel, readModel } from '@/lib/model-convert'
import { useT } from '../kitchen/lang'
import { boxModel, shrinkPhoto } from './photo'
import { reloadCatalog } from './supplier-catalog'

const FIELD =
  'h-9 min-w-0 rounded-lg border border-border bg-background px-2 text-sm outline-none focus:border-primary'
const SURFACE_KINDS = ['tile', 'flooring', 'wallPanel', 'worktop', 'other'] as const
const OBJECT_KINDS = ['furniture', 'sanitary', 'lighting', 'hardware', 'other'] as const
const MAX_MODEL_BYTES = 24 * 1024 * 1024

type Draft = {
  /** A picture to lay, a picture to stand as a box, or a model as it is. */
  file: Blob
  model: boolean
  shape: 'surface' | 'object'
  name: string
  category: (typeof SURFACE_KINDS)[number] | (typeof OBJECT_KINDS)[number]
  width: number
  height: number
  depth: number
  /** For a surface: what a square metre of it costs, so the quote can count it. 0 leaves it out. */
  price?: number
  /** A small picture of a model for the list, when one could be made. */
  thumb: Blob | null
  /** Read from another program's file and written out as GLB here: it can be turned and resized. */
  converted?: boolean
}

/**
 * A model's three sizes in millimetres and a small picture of it. Null when this browser cannot
 * read the file (some are packed in ways that need more than is loaded here): the sizes are then
 * typed by hand.
 */
async function lookAtModel(file: Blob): Promise<{ size: number[]; thumb: Blob | null } | null> {
  try {
    const [THREE, { GLTFLoader }] = await Promise.all([
      import('three'),
      import('three/addons/loaders/GLTFLoader.js'),
    ])
    const { scene } = await new GLTFLoader().parseAsync(await file.arrayBuffer(), '')
    const box = new THREE.Box3().setFromObject(scene)
    const extent = box.getSize(new THREE.Vector3())
    if (!(extent.x > 0 && extent.y > 0 && extent.z > 0)) return null
    const size = [extent.x, extent.y, extent.z].map((m) =>
      Math.min(6000, Math.max(10, Math.round(m * 1000))),
    )
    let thumb: Blob | null = null
    try {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 320
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false })
      renderer.setClearColor('#f1eee8')
      const centre = box.getCenter(new THREE.Vector3())
      const reach = extent.length()
      const camera = new THREE.PerspectiveCamera(32, 1, reach / 100, reach * 10)
      camera.position.set(centre.x + reach * 0.9, centre.y + reach * 0.55, centre.z + reach * 1.2)
      camera.lookAt(centre)
      const stage = new THREE.Scene()
      stage.add(scene, new THREE.HemisphereLight('#ffffff', '#8a8580', 2.4))
      const sun = new THREE.DirectionalLight('#ffffff', 2)
      sun.position.set(2, 4, 3)
      stage.add(sun)
      renderer.render(stage, camera)
      thumb = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.85),
      )
      renderer.dispose()
      renderer.forceContextLoss()
    } catch {
      thumb = null
    }
    return { size, thumb }
  } catch {
    return null
  }
}

const post = (address: string, body: BodyInit, json = false) =>
  fetch(address, {
    method: 'POST',
    body,
    headers: json ? { 'Content-Type': 'application/json' } : undefined,
  })

/** Saves what the form describes, then its files. Says what went wrong, or null when all is kept. */
async function keep(draft: Draft): Promise<'o_failed' | 'o_full' | 'o_tooLarge' | null> {
  const surface = draft.shape === 'surface'
  const made = await post(
    '/api/kitchen/assets',
    JSON.stringify({
      name: draft.name.trim(),
      category: draft.category,
      shape: draft.shape,
      unit: surface ? 'm2' : 'pcs',
      price: surface ? Math.max(0, Math.round(draft.price ?? 0)) : 0,
      width: draft.width,
      height: draft.height,
      depth: surface ? 0 : draft.depth,
      note: '',
    }),
    true,
  ).catch(() => null)
  if (!made?.ok) return made?.status === 409 ? 'o_full' : 'o_failed'
  const { id } = (await made.json()) as { id: string }
  const send = (what: 'photo' | 'model', file: Blob) =>
    post(`/api/kitchen/assets/file?asset=${id}&what=${what}`, file).then(
      (response) => response.ok,
      () => false,
    )
  let ok = true
  if (draft.model) {
    ok = await send('model', draft.file)
    if (ok && draft.thumb) await send('photo', draft.thumb)
  } else {
    ok = await send('photo', draft.file)
    if (ok && !surface)
      ok = await send(
        'model',
        await boxModel(draft.file, draft.width / 1000, draft.height / 1000, draft.depth / 1000),
      )
  }
  // Half a thing is worse than none: without its file it could be neither laid nor placed.
  if (!ok) await fetch(`/api/kitchen/assets?id=${id}`, { method: 'DELETE' }).catch(() => {})
  return ok ? null : 'o_failed'
}

/** The shop's own tiles, boards, wallpapers and models: add one, lay one, take one away. */
export function OwnAssets({
  products,
  arm,
  active,
}: {
  products: CatalogProduct[]
  arm: (ref: string) => void
  active: string | undefined
}) {
  const { lang, t } = useT()
  const picker = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [state, setState] = useState<'idle' | 'busy'>('idle')
  const [problem, setProblem] = useState<
    'o_badFile' | 'o_tooLarge' | 'o_failed' | 'o_full' | 'o_badModel' | 'o_closedModel' | null
  >(null)
  /** What a converted model was read from, to turn it or write it at other sizes. */
  const source = useRef<{ files: File[]; turns: number; read: ReadModel } | null>(null)
  const preview = useMemo(
    () => (draft?.converted && draft.thumb ? URL.createObjectURL(draft.thumb) : null),
    [draft?.converted, draft?.thumb],
  )
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview])
  const set = (patch: Partial<Draft>) => setDraft((d) => d && { ...d, ...patch })
  const surfaces = products.filter((p) => p.shape === 'surface' && p.photoUrl)
  const models = products.filter((p) => p.shape === 'object' && p.modelUrl)

  /** A model from another program: read, stood on the floor in metres, and made a GLB. */
  const convert = async (files: File[], turns = 0, keep?: Draft) => {
    setProblem(null)
    setState('busy')
    const read = await readModel(files, turns)
    const glb = read && (await modelGlb(read).catch(() => null))
    if (!read || !glb) {
      setState('idle')
      return setProblem('o_badModel')
    }
    if (glb.size > MAX_MODEL_BYTES) {
      setState('idle')
      return setProblem('o_tooLarge')
    }
    const seen = await lookAtModel(glb)
    setState('idle')
    source.current = { files, turns, read }
    const main = files.find((file) => modelKind(file.name)) ?? files[0]!
    setDraft({
      file: glb,
      model: true,
      shape: 'object',
      name: keep?.name ?? main.name.replace(/\.[^.]+$/, '').slice(0, 120),
      category: keep?.category ?? 'furniture',
      width: read.size[0],
      height: read.size[1],
      depth: read.size[2],
      thumb: seen?.thumb ?? null,
      converted: true,
    })
  }
  const pick = (files: File[]) => {
    const models = files.filter((file) => modelKind(file.name))
    if (models.length > 0 && !(files.length === 1 && /\.glb$/i.test(files[0]!.name)))
      return void convert(files)
    if (files.some((file) => CLOSED_KINDS.test(file.name))) return setProblem('o_closedModel')
    if (files[0]) void choose(files[0])
  }

  const choose = async (file: File) => {
    setProblem(null)
    const name = file.name.replace(/\.[^.]+$/, '').slice(0, 120)
    if (/\.glb$/i.test(file.name)) {
      if (file.size > MAX_MODEL_BYTES) return setProblem('o_tooLarge')
      setState('busy')
      const seen = await lookAtModel(file)
      setState('idle')
      const [width = 600, height = 800, depth = 600] = seen?.size ?? []
      return setDraft({
        file,
        model: true,
        shape: 'object',
        name,
        category: 'furniture',
        width,
        height,
        depth,
        thumb: seen?.thumb ?? null,
      })
    }
    const photo = await shrinkPhoto(file, 2048).catch(() => null)
    if (!photo) return setProblem('o_badFile')
    setDraft({
      file: photo,
      model: false,
      shape: 'surface',
      name,
      category: 'tile',
      width: 600,
      height: 600,
      depth: 400,
      thumb: null,
    })
  }

  const save = async () => {
    if (!draft || draft.name.trim().length < 2) return
    setState('busy')
    // A converted model is written out again at the sizes the person gave, each way on its own.
    const from = draft.converted ? source.current?.read : null
    const sized =
      from && [draft.width, draft.height, draft.depth].some((n, i) => n !== from.size[i])
        ? await modelGlb(from, [draft.width, draft.height, draft.depth]).catch(() => null)
        : null
    const wrong = await keep(sized ? { ...draft, file: sized } : draft)
    setState('idle')
    setProblem(wrong)
    if (wrong) return
    setDraft(null)
    reloadCatalog()
  }

  const remove = async (product: CatalogProduct) => {
    if (!window.confirm(t('o_removeAsk', { name: product.name }))) return
    await fetch(`/api/kitchen/assets?id=${product.id}`, { method: 'DELETE' }).catch(() => {})
    reloadCatalog()
  }

  const size = (key: 'width' | 'height' | 'depth') => (
    <input
      aria-label={key}
      className={`${FIELD} w-full`}
      inputMode="numeric"
      max={6000}
      min={10}
      onChange={(e) => set({ [key]: Math.round(Number(e.target.value)) || 0 })}
      required
      type="number"
      value={draft?.[key] ?? 0}
    />
  )
  const sizesOk =
    !!draft &&
    [draft.width, draft.height, ...(draft.shape === 'object' ? [draft.depth] : [])].every(
      (n) => n >= 10 && n <= 6000,
    )

  return (
    <div className="flex flex-col gap-3" data-testid="own-assets">
      <input
        accept="image/jpeg,image/png,image/webp,.glb,.gltf,.obj,.mtl,.fbx,.dae,.3ds,.stl,.bin,model/gltf-binary"
        className="sr-only"
        data-testid="own-file"
        multiple
        onChange={(event) => {
          const chosen = [...(event.target.files ?? [])]
          event.target.value = ''
          if (chosen.length > 0) pick(chosen)
        }}
        ref={picker}
        type="file"
      />
      {!draft && (
        <>
          <button
            className="flex min-h-9 items-center justify-center gap-2 rounded-lg border border-primary/60 px-3 text-sm hover:bg-accent disabled:opacity-60"
            disabled={state === 'busy'}
            onClick={() => picker.current?.click()}
            type="button"
          >
            <Upload className="h-4 w-4" /> {t(state === 'busy' ? 'o_saving' : 'o_upload')}
          </button>
          <p className="text-muted-foreground text-xs">{t('o_hint')}</p>
        </>
      )}
      {draft && (
        <form
          className="flex flex-col gap-2 rounded-lg border border-primary/50 p-2"
          data-testid="own-form"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          {draft.converted && (
            <div className="flex items-center gap-2">
              {preview && (
                <img
                  alt=""
                  className="h-20 w-20 rounded-md object-cover"
                  data-testid="own-preview"
                  src={preview}
                />
              )}
              <button
                className="flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-2 text-xs hover:bg-accent disabled:opacity-60"
                data-testid="own-turn"
                disabled={state === 'busy' || !source.current}
                onClick={() => {
                  const from = source.current
                  if (from) void convert(from.files, from.turns + 1, draft)
                }}
                type="button"
              >
                <RotateCw className="h-3.5 w-3.5" /> {t('o_turn')}
              </button>
            </div>
          )}
          {!draft.model && (
            <div className="flex gap-1 rounded-lg bg-muted p-1">
              {(['surface', 'object'] as const).map((shape) => (
                <button
                  aria-pressed={draft.shape === shape}
                  className={`min-h-8 flex-1 rounded-md px-2 text-xs ${
                    draft.shape === shape
                      ? 'bg-background font-medium shadow-sm'
                      : 'text-muted-foreground'
                  }`}
                  data-own-shape={shape}
                  key={shape}
                  onClick={() =>
                    set({ shape, category: shape === 'surface' ? 'tile' : 'furniture' })
                  }
                  type="button"
                >
                  {t(shape === 'surface' ? 'o_asSurface' : 'o_asObject')}
                </button>
              ))}
            </div>
          )}
          <input
            aria-label={t('m_name')}
            className={FIELD}
            maxLength={120}
            minLength={2}
            onChange={(e) => set({ name: e.target.value })}
            placeholder={t('m_name')}
            required
            value={draft.name}
          />
          <select
            aria-label={t('m_category')}
            className={FIELD}
            onChange={(e) => set({ category: e.target.value as Draft['category'] })}
            value={draft.category}
          >
            {(draft.shape === 'surface' ? SURFACE_KINDS : OBJECT_KINDS).map((kind) => (
              <option key={kind} value={kind}>
                {t(`pc_${kind}`)}
              </option>
            ))}
          </select>
          <span className="text-muted-foreground text-xs">
            {t(draft.shape === 'surface' ? 'o_pieceSize' : 'o_modelSize')}
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {size('width')}
            {size('height')}
            {draft.shape === 'object' && size('depth')}
          </div>
          {draft.shape === 'surface' && (
            <label className="flex flex-col gap-1 text-muted-foreground text-xs">
              {t('o_price')}
              <input
                className={FIELD}
                data-testid="own-price"
                inputMode="numeric"
                max={100_000_000}
                min={0}
                onChange={(e) => set({ price: Math.round(Number(e.target.value)) || 0 })}
                placeholder="0"
                type="number"
                value={draft.price || ''}
              />
            </label>
          )}
          <div className="flex gap-2">
            <button
              className="min-h-9 flex-1 rounded-lg bg-primary px-3 text-primary-foreground text-sm disabled:opacity-60"
              disabled={state === 'busy' || !sizesOk}
              type="submit"
            >
              {t(state === 'busy' ? 'o_saving' : 'save')}
            </button>
            <button
              className="min-h-9 rounded-lg border border-border px-3 text-sm hover:bg-accent"
              onClick={() => setDraft(null)}
              type="button"
            >
              {t('cancel')}
            </button>
          </div>
        </form>
      )}
      {problem && (
        <p className="text-red-600 text-xs" role="alert">
          {t(problem)}
        </p>
      )}
      {products.length === 0 && !draft && (
        <p className="text-muted-foreground text-xs">{t('o_empty')}</p>
      )}
      {surfaces.length > 0 && (
        <ul className="grid grid-cols-3 gap-2">
          {surfaces.map((product) => {
            const ref = toLibraryMaterialRef(`market-${product.id}`)
            const chosen = active === ref
            return (
              <li className="relative" key={product.id}>
                <button
                  aria-pressed={chosen}
                  className={`flex w-full flex-col gap-1 rounded-lg border p-1 text-left text-xs transition-colors hover:bg-accent ${
                    chosen ? 'border-primary bg-primary/15' : 'border-border'
                  }`}
                  data-own-surface={product.name}
                  onClick={() => arm(ref)}
                  title={product.name}
                  type="button"
                >
                  <img
                    alt=""
                    className="aspect-square w-full rounded-md object-cover"
                    loading="lazy"
                    src={product.photoUrl!}
                  />
                  <span className="truncate">{product.name}</span>
                  <span className="truncate text-muted-foreground tabular-nums">
                    {product.width} × {product.height}
                    {product.price > 0 && ` · ${formatMoney(lang, product.price, 'KZT')}`}
                  </span>
                </button>
                <button
                  aria-label={`${t('remove')}: ${product.name}`}
                  className="absolute top-1.5 right-1.5 rounded-md bg-black/60 p-1 text-white hover:bg-black/80"
                  onClick={() => void remove(product)}
                  type="button"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {models.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h4 className="text-muted-foreground text-xs">{t('o_models')}</h4>
          <ul className="flex flex-col gap-1">
            {models.map((product) => (
              <li
                className="flex items-center gap-2 rounded-lg border border-border p-1 text-xs"
                data-own-model={product.name}
                key={product.id}
              >
                {product.photoUrl ? (
                  <img alt="" className="h-9 w-9 rounded-md object-cover" src={product.photoUrl} />
                ) : (
                  <Box className="h-9 w-9 p-2 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1 truncate">
                  {product.name}
                  <span className="block text-muted-foreground tabular-nums">
                    {product.width} × {product.height} × {product.depth}
                  </span>
                </span>
                <button
                  aria-label={`${t('remove')}: ${product.name}`}
                  className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                  onClick={() => void remove(product)}
                  type="button"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
