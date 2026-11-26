'use client'

import { type CSSProperties, useMemo } from 'react'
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

/**
 * One full turn of a room to look round in. Where it lies is said in `style` when it is to cover
 * something: the viewer sets its own position, which a class cannot override.
 */
export function PanoViewer({
  src,
  label,
  className = '',
  style,
}: {
  src: string
  label: string
  className?: string
  style?: CSSProperties
}) {
  const words = useTourWords()
  const stops = useMemo(() => [{ src, name: '', x: 0, z: 0, heading: 0 }], [src])
  return (
    <TourViewer className={className} label={label} stops={stops} style={style} words={words} />
  )
}
