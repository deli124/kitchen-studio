'use client'

import { createElement, useEffect, useState } from 'react'
import { useT } from './lang'

/** google/model-viewer (Apache-2.0): turn, zoom, and place in the room on phones with AR. */
export function ArView({ src, company, phone }: { src: string; company: string; phone: string }) {
  const { t } = useT()
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let live = true
    // The bundled build carries its own three.js, so it cannot clash with the editor's.
    void import('@google/model-viewer/dist/model-viewer.min.js').then(() => live && setReady(true))
    return () => {
      live = false
    }
  }, [])
  return (
    <main className="flex h-dvh flex-col bg-[#d9d1c3] text-[#1c1a17]">
      <header className="flex items-baseline justify-between gap-3 px-4 py-3">
        <strong className="truncate">{company}</strong>
        {phone && (
          <a className="shrink-0 underline" href={`tel:${phone.replace(/[^\d+]/g, '')}`}>
            {phone}
          </a>
        )}
      </header>
      <div className="relative min-h-0 flex-1" data-testid="ar-stage">
        {ready ? (
          createElement(
            'model-viewer',
            {
              src,
              alt: company,
              ar: true,
              'ar-modes': 'scene-viewer quick-look webxr',
              'ar-scale': 'fixed',
              'camera-controls': true,
              'touch-action': 'pan-y',
              'camera-orbit': '-22deg 68deg 105%',
              'shadow-intensity': '0.8',
              exposure: '1.05',
              style: { width: '100%', height: '100%' },
            },
            createElement(
              'button',
              {
                slot: 'ar-button',
                className:
                  'absolute bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#1c1a17] px-6 py-3.5 font-medium text-white shadow-lg',
              },
              t('arButton'),
            ),
          )
        ) : (
          <p className="p-6 text-center">{t('loading')}</p>
        )}
      </div>
    </main>
  )
}
