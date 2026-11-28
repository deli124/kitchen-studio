'use client'

import { type TourPlan, tourLinks } from '@kitchen/quote/tour'
import { Compass, LayoutGrid, Maximize2, Minimize2 } from 'lucide-react'
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react'
import type { Texture } from 'three'
import { lookAngle, zoomRange } from '@/lib/panorama'

/** A picture twice as wide as it is high is a full turn of a room, not a flat view of it. */
export const isPanorama = (width: number, height: number) =>
  height > 0 && Math.abs(width / height - 2) < 0.02

export type TourStop = {
  src: string
  /** The room; empty for a single panorama that belongs to no walk. */
  name: string
  /** Where it was taken on the plan, in metres, and the camera's turn then, in radians. */
  x: number
  z: number
  heading: number
}

type Words = { rooms: string; full: string; small: string; tilt: string; drag: string }

/** Styles are written out here: the customer's page carries none of the editor's. */
const CHIP: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
  minWidth: 38,
  height: 38,
  padding: '0 10px',
  border: 0,
  borderRadius: 999,
  background: 'rgb(0 0 0 / 0.55)',
  color: '#fff',
  fontSize: 13,
  lineHeight: 1,
  cursor: 'pointer',
  backdropFilter: 'blur(6px)',
}
const EYE = 1.5
const DOOR = 1.05

/**
 * Rooms seen from one spot each, in every direction: drag to look round, pinch or scroll to zoom,
 * tap a doorway's label to walk through it, or pick a room below or on the small plan. With one
 * picture and no plan it is simply that picture to look round in. A stop given a new picture
 * (the finished one after a quick first look) changes in place, where one is looking.
 */
export function TourViewer({
  stops,
  plan = null,
  label,
  words,
  className = '',
  style,
}: {
  stops: TourStop[]
  plan?: TourPlan | null
  label: string
  words: Words
  className?: string
  style?: CSSProperties
}) {
  const holder = useRef<HTMLDivElement>(null)
  const marks = useRef<HTMLDivElement>(null)
  const cone = useRef<SVGPathElement>(null)
  const [at, setAt] = useState(0)
  const [full, setFull] = useState(false)
  const [strip, setStrip] = useState(true)
  const [tilting, setTilting] = useState(false)
  const [canTilt, setCanTilt] = useState(false)
  const go = useRef<(index: number) => void>(() => {})
  const tilt = useRef<() => void>(() => {})
  const redraw = useRef<() => void>(() => {})
  /** Shows a stop's picture afresh: it has been given a new one. */
  const renew = useRef<(index: number) => void>(() => {})
  const latest = useRef(stops)
  latest.current = stops
  const shown = useRef<string[]>([])
  const here = Math.min(at, stops.length - 1)
  const walk = stops.length > 1
  const scenes = useMemo(
    () => stops.map(({ name, x, z, heading }) => ({ name, x, z, heading })),
    [stops],
  )
  /** The rooms and where each was taken, without their pictures: the viewer is built once for these. */
  const layout = scenes.map(({ name, x, z, heading }) => `${name}|${x}|${z}|${heading}`).join('\n')
  const links = useMemo(
    () => (plan && walk ? tourLinks(plan, scenes, here) : []),
    [plan, scenes, here, walk],
  )
  const drawn = plan && plan.rooms.length > 0 && walk ? plan : null
  const box = useMemo(() => {
    if (!drawn) return null
    const points = drawn.rooms.flatMap((room) => room.polygon)
    const xs = points.map((p) => p[0])
    const zs = points.map((p) => p[1])
    const [x, z] = [Math.min(...xs), Math.min(...zs)]
    return { x, z, w: Math.max(...xs) - x, d: Math.max(...zs) - z }
  }, [drawn])

  useEffect(() => {
    setCanTilt(
      typeof window !== 'undefined' &&
        'DeviceOrientationEvent' in window &&
        'ontouchstart' in window,
    )
  }, [])

  // The doorway labels and the frame's size change with the room and the layout: placed afresh.
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are what moves the labels
  useEffect(() => redraw.current(), [links, full, strip])

  // A stop whose picture changed is shown afresh, without starting over.
  useEffect(() => {
    stops.forEach((stop, index) => {
      if (shown.current[index] !== undefined && shown.current[index] !== stop.src)
        renew.current(index)
    })
    shown.current = stops.map((stop) => stop.src)
  }, [stops])

  // biome-ignore lint/correctness/useExhaustiveDependencies: built once for a set of rooms; the current one is switched, and a picture swapped, from inside
  useEffect(() => {
    const host = holder.current
    const stops = latest.current
    if (!host || stops.length === 0) return
    let gone = false
    let stop = () => {}
    void (async () => {
      const THREE = await import('three')
      if (gone) return
      const canvas = document.createElement('canvas')
      canvas.style.cssText =
        'display:block;width:100%;height:100%;cursor:grab;touch-action:none;transition:opacity .28s'
      host.prepend(canvas)
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
      const scene = new THREE.Scene()
      const camera = new THREE.PerspectiveCamera(lookAngle(1), 1, 0.1, 100)
      camera.rotation.order = 'YXZ'
      const geometry = new THREE.SphereGeometry(10, 96, 64)
      // Seen from inside, with the middle of the picture straight ahead.
      geometry.scale(-1, 1, 1)
      const material = new THREE.MeshBasicMaterial({ color: 0x1a1a1a })
      const ball = new THREE.Mesh(geometry, material)
      ball.rotation.y = -Math.PI / 2
      scene.add(ball)

      type Loaded = { src: string; made: Promise<Texture>; texture?: Texture; dropped?: boolean }
      /**
       * The pictures on the card: the one shown and those a doorway away. A panorama of 6K or 8K is
       * a hundred megabytes or more there, too much for a phone to keep one of every room.
       */
      const textures = new Map<number, Loaded>()
      const drop = (index: number) => {
        const loaded = textures.get(index)
        if (!loaded) return
        textures.delete(index)
        loaded.dropped = true
        if (loaded.texture && loaded.texture !== material.map) loaded.texture.dispose()
      }
      const picture = (index: number) => {
        const src = latest.current[index]!.src
        const known = textures.get(index)
        if (known && known.src === src) return known.made
        drop(index)
        const loaded: Loaded = {
          src,
          made: new THREE.TextureLoader().loadAsync(src).then((texture) => {
            texture.colorSpace = THREE.SRGBColorSpace
            texture.anisotropy = renderer.capabilities.getMaxAnisotropy()
            if (loaded.dropped) texture.dispose()
            else loaded.texture = texture
            return texture
          }),
        }
        loaded.made.catch(() => {
          if (textures.get(index) === loaded) textures.delete(index)
        })
        textures.set(index, loaded)
        return loaded.made
      }

      let current = 0
      let yaw = 0
      // Opens looking at the floor from high up and swings level, so it reads as a place at once.
      let pitch = -1.35
      camera.fov = 118
      let opening: number | null = performance.now()
      /** How far one has zoomed, as a share of the angle the view opens at. */
      let zoomed = 1
      /** The angle the frame's shape calls for, times the zoom, within the range it allows. */
      const fit = () => {
        const [closest, widest] = zoomRange(camera.aspect)
        camera.fov = Math.min(widest, Math.max(closest, lookAngle(camera.aspect) * zoomed))
        camera.updateProjectionMatrix()
      }
      let touched = false
      let frame = 0
      const aim = new THREE.Vector3()
      const place = () => {
        const layer = marks.current
        if (!layer) return
        const from = stops[current]!
        for (const mark of layer.children as unknown as HTMLElement[]) {
          const dx = Number(mark.dataset.x) - from.x
          const dz = Number(mark.dataset.z) - from.z
          const turn = Math.atan2(-dx, -dz) - from.heading
          const rise = Math.atan2(DOOR - EYE, Math.hypot(dx, dz))
          aim
            .set(-Math.sin(turn) * Math.cos(rise), Math.sin(rise), -Math.cos(turn) * Math.cos(rise))
            .multiplyScalar(5)
            .project(camera)
          const seen = aim.z < 1 && Math.abs(aim.x) < 1.1 && Math.abs(aim.y) < 1.1
          mark.style.display = seen ? 'flex' : 'none'
          if (seen)
            mark.style.transform = `translate(-50%, -50%) translate(${((aim.x + 1) / 2) * host.clientWidth}px, ${((1 - aim.y) / 2) * host.clientHeight}px)`
        }
        if (cone.current) {
          const from2 = stops[current]!
          const turn = from2.heading + yaw
          const half = (camera.fov * camera.aspect * Math.PI) / 360
          const reach = 1.6
          const ray = (angle: number) =>
            `${from2.x - Math.sin(angle) * reach},${from2.z - Math.cos(angle) * reach}`
          cone.current.setAttribute(
            'd',
            `M${from2.x},${from2.z} L${ray(turn + Math.min(half, 1.2))} L${ray(turn - Math.min(half, 1.2))} Z`,
          )
        }
      }
      const draw = () => {
        if (frame || gone) return
        frame = requestAnimationFrame((now) => {
          frame = 0
          const { clientWidth: width, clientHeight: height } = host
          if (width === 0 || height === 0) return
          if (
            canvas.width !== Math.round(width * renderer.getPixelRatio()) ||
            canvas.height !== Math.round(height * renderer.getPixelRatio())
          ) {
            renderer.setSize(width, height, false)
            camera.aspect = width / height
            if (opening === null) fit()
          }
          if (opening !== null) {
            const part = Math.min(1, (now - opening) / 1900)
            const eased = 1 - (1 - part) ** 3
            const rest = lookAngle(camera.aspect)
            const start = Math.min(118, rest + 46)
            pitch = -1.35 * (1 - eased)
            camera.fov = start - (start - rest) * eased
            yaw -= 0.006 * (1 - eased)
            camera.updateProjectionMatrix()
            if (part >= 1) {
              opening = null
              fit()
            }
          }
          // How wide it looks, for a check to read.
          if (opening === null) host.dataset.fov = camera.fov.toFixed(1)
          camera.rotation.set(pitch, yaw, 0)
          camera.updateMatrixWorld()
          renderer.render(scene, camera)
          place()
          if (opening !== null) return draw()
          if (!touched) {
            yaw -= 0.0011
            draw()
          }
          // Once someone has turned it, where it points: how a check on a phone sees the turn.
          else host.dataset.yaw = yaw.toFixed(3)
        })
      }
      const settle = () => {
        touched = true
        if (opening !== null) {
          opening = null
          pitch = Math.max(pitch, -0.2)
          fit()
        }
      }
      const show = async (index: number, keepHeading: boolean) => {
        const src = latest.current[index]!.src
        const texture = await picture(index).catch(() => null)
        // Given another picture while this one loaded: that one is on its way.
        if (gone || !texture || latest.current[index]!.src !== src) return
        if (keepHeading) yaw += stops[current]!.heading - stops[index]!.heading
        current = index
        const before = material.map
        material.map = texture
        material.color.set(0xffffff)
        material.needsUpdate = true
        if (
          before &&
          before !== texture &&
          ![...textures.values()].some((t) => t.texture === before)
        )
          before.dispose()
        host.dataset.src = src
        setAt(index)
        draw()
        // The rooms one doorway away are fetched ahead, so stepping through is instant; the rest
        // are let go of.
        const near = new Set([
          index,
          ...(plan ? tourLinks(plan, scenes, index).map((l) => l.to) : []),
        ])
        for (const other of [...textures.keys()]) if (!near.has(other)) drop(other)
        for (const other of near) if (other !== index) void picture(other).catch(() => {})
      }
      renew.current = (index) => {
        if (index === current) return void show(index, false)
        if (!textures.has(index)) return
        drop(index)
        void picture(index).catch(() => {})
      }
      go.current = (index) => {
        if (index === current || index < 0 || index >= stops.length) return
        settle()
        canvas.style.opacity = '0'
        setTimeout(() => {
          void show(index, true).then(() => {
            canvas.style.opacity = '1'
          })
        }, 240)
      }
      redraw.current = draw
      void show(0, false)

      const fingers = new Map<number, { x: number; y: number }>()
      const spread = () => {
        const [a, b] = [...fingers.values()]
        return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
      }
      const zoom = (factor: number) => {
        const [closest, widest] = zoomRange(camera.aspect)
        const rest = lookAngle(camera.aspect)
        zoomed = Math.min(widest, Math.max(closest, camera.fov * factor)) / rest
        fit()
        draw()
      }
      const down = (event: PointerEvent) => {
        settle()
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
        settle()
        zoom(event.deltaY > 0 ? 1.08 : 0.93)
      }
      const key = (event: KeyboardEvent) => {
        const turn = (
          {
            ArrowLeft: [0.12, 0],
            ArrowRight: [-0.12, 0],
            ArrowUp: [0, 0.1],
            ArrowDown: [0, -0.1],
          } as Record<string, [number, number]>
        )[event.key]
        if (!turn) return
        event.preventDefault()
        settle()
        yaw += turn[0]
        pitch = Math.min(1.45, Math.max(-1.45, pitch + turn[1]))
        draw()
      }
      // A phone held up and turned looks round the room. Portrait only; the first reading sets
      // which way is ahead.
      let ahead: number | null = null
      const turned = (event: DeviceOrientationEvent) => {
        if (event.alpha === null || event.beta === null) return
        const compass = (event.alpha * Math.PI) / 180
        if (ahead === null) ahead = compass - yaw
        yaw = compass - ahead
        pitch = Math.min(1.45, Math.max(-1.45, ((event.beta - 90) * Math.PI) / 180))
        draw()
      }
      let listening = false
      tilt.current = () => {
        if (listening) {
          window.removeEventListener('deviceorientation', turned)
          listening = false
          setTilting(false)
          return
        }
        const ask = (
          DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }
        ).requestPermission
        void (ask ? ask.call(DeviceOrientationEvent) : Promise.resolve('granted'))
          .then((answer) => {
            if (answer !== 'granted' || gone) return
            settle()
            ahead = null
            window.addEventListener('deviceorientation', turned)
            listening = true
            setTilting(true)
          })
          .catch(() => {})
      }
      canvas.addEventListener('pointerdown', down)
      canvas.addEventListener('pointermove', move)
      canvas.addEventListener('pointerup', up)
      canvas.addEventListener('pointercancel', up)
      canvas.addEventListener('wheel', wheel, { passive: false })
      host.addEventListener('keydown', key)
      const sized = new ResizeObserver(draw)
      sized.observe(host)
      stop = () => {
        renew.current = () => {}
        cancelAnimationFrame(frame)
        sized.disconnect()
        host.removeEventListener('keydown', key)
        window.removeEventListener('deviceorientation', turned)
        canvas.remove()
        geometry.dispose()
        material.dispose()
        for (const index of [...textures.keys()]) drop(index)
        material.map?.dispose()
        renderer.dispose()
        renderer.forceContextLoss()
      }
    })()
    return () => {
      gone = true
      stop()
    }
  }, [layout])

  return (
    <div
      aria-label={label}
      className={className}
      data-testid="pano-viewer"
      ref={holder}
      role="application"
      style={{
        position: 'relative',
        overflow: 'hidden',
        background: '#000',
        userSelect: 'none',
        ...style,
        ...(full
          ? {
              position: 'fixed',
              inset: 0,
              zIndex: 1000,
              width: '100vw',
              height: '100dvh',
              aspectRatio: 'auto',
            }
          : {}),
      }}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys turn the view
      tabIndex={0}
    >
      {/* Doorways to the rooms next door. */}
      <div ref={marks} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
        {links.map((link) => (
          <button
            data-tour-door={stops[link.to]!.name}
            data-x={link.door[0]}
            data-z={link.door[1]}
            key={`${link.to}:${link.door.join()}`}
            onClick={() => go.current(link.to)}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              display: 'none',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 6,
              border: 0,
              background: 'none',
              color: '#fff',
              cursor: 'pointer',
              pointerEvents: 'auto',
              padding: 0,
            }}
            type="button"
          >
            <span
              style={{
                padding: '4px 10px',
                borderRadius: 8,
                background: 'rgb(0 0 0 / 0.6)',
                fontSize: 13,
                whiteSpace: 'nowrap',
              }}
            >
              {stops[link.to]!.name}
            </span>
            <span
              style={{
                width: 30,
                height: 30,
                borderRadius: '50%',
                border: '2px solid #fff',
                background: 'rgb(255 255 255 / 0.25)',
                boxShadow: '0 0 0 6px rgb(255 255 255 / 0.18)',
              }}
            />
          </button>
        ))}
      </div>
      {walk && stops[here]!.name && (
        <div
          data-testid="tour-room"
          style={{
            ...CHIP,
            position: 'absolute',
            left: 12,
            top: 12,
            cursor: 'default',
            height: 32,
          }}
        >
          {stops[here]!.name} · {here + 1}/{stops.length}
        </div>
      )}
      {drawn && box && (
        <svg
          aria-hidden="true"
          data-testid="tour-map"
          style={{
            position: 'absolute',
            right: 12,
            top: 12,
            width: full ? 190 : 128,
            maxWidth: '38%',
            borderRadius: 10,
            background: 'rgb(0 0 0 / 0.5)',
            backdropFilter: 'blur(6px)',
          }}
          viewBox={`${box.x - 0.4} ${box.z - 0.4} ${box.w + 0.8} ${box.d + 0.8}`}
        >
          {drawn.rooms.map((room) => {
            const index = stops.findIndex((stop) => stop.name === room.name)
            return (
              <polygon
                fill={index === here ? 'rgb(255 255 255 / 0.28)' : 'rgb(255 255 255 / 0.1)'}
                key={`${room.name}${room.polygon[0]!.join()}`}
                onClick={() => index >= 0 && go.current(index)}
                points={room.polygon.map((p) => p.join(',')).join(' ')}
                stroke="#fff"
                strokeWidth={0.06}
                style={{ cursor: index >= 0 ? 'pointer' : 'default' }}
              />
            )
          })}
          <path d="" fill="rgb(255 196 77 / 0.55)" ref={cone} />
          {stops.map((stop, index) => (
            <circle
              cx={stop.x}
              cy={stop.z}
              fill={index === here ? '#ffc44d' : '#fff'}
              key={stop.src}
              r={index === here ? 0.2 : 0.13}
              style={{ pointerEvents: 'none' }}
            />
          ))}
        </svg>
      )}
      <div
        style={{
          position: 'absolute',
          right: 12,
          bottom: walk && strip ? 96 : 12,
          display: 'flex',
          gap: 8,
        }}
      >
        {canTilt && (
          <button
            aria-label={words.tilt}
            aria-pressed={tilting}
            onClick={() => tilt.current()}
            style={{ ...CHIP, background: tilting ? '#8a6424' : CHIP.background }}
            title={words.tilt}
            type="button"
          >
            <Compass size={18} />
          </button>
        )}
        <button
          aria-label={full ? words.small : words.full}
          data-testid="tour-full"
          onClick={() => setFull((value) => !value)}
          style={CHIP}
          title={full ? words.small : words.full}
          type="button"
        >
          {full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
        </button>
      </div>
      <div
        style={{
          position: 'absolute',
          left: 12,
          bottom: walk && strip ? 96 : 12,
          display: 'flex',
          gap: 8,
        }}
      >
        {walk ? (
          <button
            aria-expanded={strip}
            onClick={() => setStrip((value) => !value)}
            style={CHIP}
            type="button"
          >
            <LayoutGrid size={18} /> {words.rooms}
          </button>
        ) : (
          <span style={{ ...CHIP, cursor: 'default', height: 30, fontSize: 12 }}>
            360° · {words.drag}
          </span>
        )}
      </div>
      {walk && strip && (
        <div
          data-testid="tour-strip"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            display: 'flex',
            gap: 8,
            padding: 8,
            overflowX: 'auto',
            background: 'linear-gradient(transparent, rgb(0 0 0 / 0.65))',
          }}
        >
          {stops.map((stop, index) => (
            <button
              aria-pressed={index === here}
              data-tour-stop={stop.name}
              key={stop.src}
              onClick={() => go.current(index)}
              style={{
                position: 'relative',
                flex: 'none',
                width: 104,
                height: 70,
                padding: 0,
                borderRadius: 8,
                overflow: 'hidden',
                border: `2px solid ${index === here ? '#ffc44d' : 'rgb(255 255 255 / 0.5)'}`,
                background: '#222',
                cursor: 'pointer',
              }}
              type="button"
            >
              <img
                alt=""
                loading="lazy"
                src={stop.src}
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
              />
              <span
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: 0,
                  padding: '2px 4px',
                  background: 'rgb(0 0 0 / 0.6)',
                  color: '#fff',
                  fontSize: 12,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {stop.name}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
