'use client'

import type { MessageKey } from '@kitchen/quote'
import { Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { KitchenProject } from '@/lib/kitchen-project'
import { LangPicker, useT } from './lang'
import { useClientQuote } from './use-client-quote'

/** One sticker per board, 70 × 37 mm, 24 to an A4 sheet. The code holds the part number and size. */
export function PartLabels({ project }: { project: KitchenProject }) {
  const { t } = useT()
  const { quote, error } = useClientQuote(project)
  const [codes, setCodes] = useState<Map<string, string> | null>(null)
  const short = project.id.slice(0, 6).toUpperCase()

  useEffect(() => {
    if (!quote) return
    let live = true
    void import('qrcode').then(async (qr) => {
      const made = await Promise.all(
        quote.takeoff.parts.map(
          async (part) =>
            [
              part.id,
              await qr.toString(
                `${short}/${part.id}/${part.length}x${part.width}x${part.thickness}`,
                {
                  type: 'svg',
                  margin: 0,
                  errorCorrectionLevel: 'M',
                },
              ),
            ] as const,
        ),
      )
      if (live) setCodes(new Map(made))
    })
    return () => {
      live = false
    }
  }, [quote, short])

  if (error) return <p className="p-8 text-red-700">{error}</p>
  if (!quote || !codes) return <p className="p-8">{t('loading')}</p>
  const stickers = quote.takeoff.parts.flatMap((part) =>
    Array.from({ length: part.qty }, (_, i) => ({ part, n: i + 1, key: `${part.id}-${i}` })),
  )
  return (
    <div className="ks-doc">
      <div className="ks-toolbar">
        <LangPicker className="ks-light" />
        <button onClick={() => window.print()} type="button">
          <Printer size={16} /> {t('printPdf')}
        </button>
        <span>{stickers.length}</span>
      </div>
      <div className="ks-labels">
        {stickers.map(({ part, n, key }) => (
          <div className="ks-label" key={key}>
            <img
              alt=""
              src={`data:image/svg+xml;utf8,${encodeURIComponent(codes.get(part.id) ?? '')}`}
            />
            <div>
              <strong>
                {part.moduleLabel} · {t(`p_${part.kind}` as MessageKey)}
              </strong>
              <span className="ks-label-size">
                {part.length} × {part.width} × {part.thickness}
              </span>
              <span>
                {t('edgeLong')}: {part.edgeLong} · {t('edgeShort')}: {part.edgeShort}
              </span>
              <span>
                {project.name.slice(0, 24)} · {short} · {n}/{part.qty}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
