'use client'

import { useMemo } from 'react'
import { useT } from './lang'
import { TourViewer } from './tour-viewer'

export { isPanorama } from './tour-viewer'

/** What the viewer's few buttons say, in the reader's language. */
export function useTourWords() {
  const { t } = useT()
  return useMemo(
    () => ({
      rooms: t('tourRooms'),
      full: t('tourFull'),
      small: t('tourSmall'),
      tilt: t('tourTilt'),
      drag: t('panoLook'),
    }),
    [t],
  )
}

/** One full turn of a room to look round in. */
export function PanoViewer({
  src,
  label,
  className = '',
}: {
  src: string
  label: string
  className?: string
}) {
  const words = useTourWords()
  const stops = useMemo(() => [{ src, name: '', x: 0, z: 0, heading: 0 }], [src])
  return <TourViewer className={className} label={label} stops={stops} words={words} />
}
