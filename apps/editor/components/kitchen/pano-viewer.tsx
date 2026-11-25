'use client'

import { useEffect, useRef } from 'react'

/** A picture twice as wide as it is high is a full turn of a room, not a flat view of it. */
export const isPanorama = (width: number, height: number) =>
  height > 0 && Math.abs(width / height - 2) < 0.02

/**
 * A room seen from one spot in every direction: drag to look round, pinch or scroll to zoom.
 * Turns slowly by itself until it is touched, so nobody takes it for a still picture.
 */
export function PanoViewer({
  src,
  label,
  className = '',
}: {
  src: string
  label: string
  className?: string
}) {
  const holder = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const host = holder.current
    if (!host) return
    let gone = false
    let stop = () => {}
    void (async () => {
      const THREE = await import('three')
      if (gone) return
      const canvas = document.createElement('canvas')
      canvas.className = 'block h-full w-full cursor-grab touch-none active:cursor-grabbing'
      host.append(canvas)
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
      const scene = new THREE.Scene()
      const camera = new THREE.PerspectiveCamera(72, 1, 0.1, 100)
      camera.rotation.order = 'YXZ'
      const geometry = new THREE.SphereGeometry(10, 72, 48)
      // Seen from inside, with the middle of the picture straight ahead.
      geometry.scale(-1, 1, 1)
      const material = new THREE.MeshBasicMaterial({ color: 0x222222 })
      const ball = new THREE.Mesh(geometry, material)
      ball.rotation.y = -Math.PI / 2
      scene.add(ball)
      let texture: import('three').Texture | null = null
      new THREE.TextureLoader().load(src, (loaded) => {
        if (gone) return loaded.dispose()
        loaded.colorSpace = THREE.SRGBColorSpace
        loaded.anisotropy = renderer.capabilities.getMaxAnisotropy()
        texture = loaded
        material.map = loaded
        material.color.set(0xffffff)
        material.needsUpdate = true
        draw()
      })

      let yaw = 0
      let pitch = 0
      let touched = false
      let frame = 0
      const draw = () => {
        if (frame || gone) return
        frame = requestAnimationFrame(() => {
          frame = 0
          const { clientWidth: width, clientHeight: height } = host
          if (width === 0 || height === 0) return
          if (canvas.width !== Math.round(width * renderer.getPixelRatio())) {
            renderer.setSize(width, height, false)
            camera.aspect = width / height
            camera.updateProjectionMatrix()
          }
          camera.rotation.set(pitch, yaw, 0)
          renderer.render(scene, camera)
          if (!touched) {
            yaw -= 0.0012
            draw()
          }
        })
      }
      const fingers = new Map<number, { x: number; y: number }>()
      const spread = () => {
        const [a, b] = [...fingers.values()]
        return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
      }
      const zoom = (factor: number) => {
        camera.fov = Math.min(95, Math.max(30, camera.fov * factor))
        camera.updateProjectionMatrix()
        draw()
      }
      const down = (event: PointerEvent) => {
        touched = true
        canvas.setPointerCapture(event.pointerId)
        fingers.set(event.pointerId, { x: event.clientX, y: event.clientY })
      }
      const move = (event: PointerEvent) => {
        const last = fingers.get(event.pointerId)
        if (!last) return
        const before = spread()
        fingers.set(event.pointerId, { x: event.clientX, y: event.clientY })
        if (fingers.size >= 2) {
          const after = spread()
          if (before > 0 && after > 0) zoom(before / after)
          return
        }
        // The picture follows the finger: as many degrees as the finger covers on the screen.
        const perPixel = (camera.fov * Math.PI) / 180 / host.clientHeight
        yaw += (event.clientX - last.x) * perPixel
        pitch = Math.min(1.45, Math.max(-1.45, pitch + (event.clientY - last.y) * perPixel))
        draw()
      }
      const up = (event: PointerEvent) => fingers.delete(event.pointerId)
      const wheel = (event: WheelEvent) => {
        event.preventDefault()
        touched = true
        zoom(event.deltaY > 0 ? 1.08 : 0.93)
      }
      const key = (event: KeyboardEvent) => {
        const turn = {
          ArrowLeft: [0.12, 0],
          ArrowRight: [-0.12, 0],
          ArrowUp: [0, 0.1],
          ArrowDown: [0, -0.1],
        }[event.key]
        if (!turn) return
        event.preventDefault()
        touched = true
        yaw += turn[0]!
        pitch = Math.min(1.45, Math.max(-1.45, pitch + turn[1]!))
        draw()
      }
      canvas.addEventListener('pointerdown', down)
      canvas.addEventListener('pointermove', move)
      canvas.addEventListener('pointerup', up)
      canvas.addEventListener('pointercancel', up)
      canvas.addEventListener('wheel', wheel, { passive: false })
      host.addEventListener('keydown', key)
      const sized = new ResizeObserver(draw)
      sized.observe(host)
      draw()
      stop = () => {
        cancelAnimationFrame(frame)
        sized.disconnect()
        host.removeEventListener('keydown', key)
        canvas.remove()
        geometry.dispose()
        material.dispose()
        texture?.dispose()
        renderer.dispose()
        renderer.forceContextLoss()
      }
    })()
    return () => {
      gone = true
      stop()
    }
  }, [src])
  return (
    <div
      aria-label={label}
      className={`relative overflow-hidden bg-black ${className}`}
      data-testid="pano-viewer"
      ref={holder}
      role="application"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys turn the view
      tabIndex={0}
    />
  )
}
