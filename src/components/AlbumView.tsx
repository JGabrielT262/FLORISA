import { motion, useInView, useScroll, useSpring, useTransform } from 'framer-motion'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { blobUrl, deleteAlbum, deleteMemory, getAlbum, listMemories, mediaPath, updateAlbum, warmMedia } from '../api'
import { CLIP_SECONDS, hoverEnd, hoverStart, playClip, preloadMusic, stopClip } from '../music'
import { avatarPath, colorVars, daysBetween, elapsed, KINDS, formatDate, monthKey, nextAnniversary, todayIso, useMediaUrl, useReducedMotion } from '../lib'
import { useMobileUi } from '../mobile'
import type { AlbumDetail, AlbumSummary, Memory, SessionUser } from '../types'
import { AlbumLoader } from './AlbumLoader'
import { AlbumWizard } from './AlbumWizard'
import { FamilyTree } from './FamilyTree'
import { HeartEmblem, hasStory, niceName, Ring, Together } from './Together'
import { InvitePanel } from './InvitePanel'
import { MemoryEditor } from './MemoryEditor'
import { MemoryViewer } from './MemoryViewer'
import { Avatar, Icon, Modal, Spinner, Tilt, useToast } from './ui'

const AlbumMap = lazy(() => import('./Maps').then((m) => ({ default: m.AlbumMap })))

export type AlbumViewMode = 'gallery' | 'carousel' | 'timeline' | 'map' | 'tree'

/* ───────── Tarjeta de recuerdo ───────── */

function MemoryCard({
  memory,
  onOpen,
  index,
  featured = false,
  onEdit,
}: {
  memory: Memory
  onOpen: () => void
  index: number
  featured?: boolean
  onEdit?: () => void
}) {
  const url = useMediaUrl(memory.id, 'thumb', memory.has_thumb)
  const mobileUi = useMobileUi()
  const [ratio, setRatio] = useState<number | null>(null)
  const shape = featured ? 'feat' : ratio === null ? 'tall' : ratio > 1.2 ? 'wide' : ratio < 0.85 ? 'tall' : 'square'
  const [y, mo, d] = memory.date.split('-').map(Number)
  const mon = new Date(y!, mo! - 1, d!).toLocaleDateString('es-MX', { month: 'short' }).replace('.', '')
  // en el celular: un div simple con una entrada en CSS (sin observadores ni animaciones de JS por foto)
  const Slot = mobileUi ? 'div' : motion.div
  const anim = mobileUi
    ? {}
    : {
        initial: { opacity: 0, y: 40, scale: 0.96 },
        whileInView: { opacity: 1, y: 0, scale: 1 },
        viewport: { once: true, margin: '-40px' },
        transition: { type: 'spring' as const, stiffness: 110, damping: 18, delay: (index % 8) * 0.04 },
      }
  return (
    <Slot
      className={`mcard-slot ${shape}${mobileUi ? ' m-in' : ''}`}
      {...anim}
      onMouseEnter={memory.has_music ? () => hoverStart(memory.id, memory.music_start ?? 0) : undefined}
      onMouseLeave={memory.has_music ? hoverEnd : undefined}
    >
      <Tilt className="mcard" max={featured ? 5 : 8} onClick={onOpen} flat={mobileUi}>
        <button type="button" className="mcard-btn" aria-label={memory.title || formatDate(memory.date)}>
          <span className="mcard-media">
            {url ? (
              <img
                src={url}
                alt=""
                draggable={false}
                decoding="async"
                onLoad={(e) => {
                  const i = e.currentTarget
                  setRatio(i.naturalWidth / i.naturalHeight)
                }}
              />
            ) : (
              <span className="thumb-empty" />
            )}
          </span>
          <span className="mcard-date">
            <b>{d}</b>
            <small>{mon}</small>
          </span>
          <span className="mcard-badges">
            {memory.has_video && (
              <span className="badge">
                <Icon name="play" size={12} />
              </span>
            )}
            {memory.has_music && (
              <span className="badge">
                <Icon name="music" size={12} />
              </span>
            )}
            {memory.lat !== null && (
              <span className="badge">
                <Icon name="pin" size={12} />
              </span>
            )}
          </span>
          <span className="mcard-caption">
            {memory.title && <strong>{memory.title}</strong>}
            {memory.note && <em>{memory.note}</em>}
            {memory.location && (
              <small>
                <Icon name="pin" size={11} /> {memory.location}
              </small>
            )}
          </span>
        </button>
      </Tilt>
      {onEdit && (
        <button
          type="button"
          className="mcard-edit"
          title="Editar recuerdo"
          aria-label={`Editar ${memory.title || 'recuerdo'}`}
          onClick={(e) => {
            e.stopPropagation()
            onEdit()
          }}
        >
          <Icon name="edit" size={15} />
        </button>
      )}
    </Slot>
  )
}

function MonthHeader({ month, items }: { month: string; items: Memory[] }) {
  const [name, year] = month.split(' de ')
  const videos = items.filter((m) => m.has_video).length
  const photos = items.length - videos
  const places = new Set(items.map((m) => m.location).filter(Boolean)).size
  return (
    <header className="month-head">
      <h2>
        {name} <span>{year}</span>
      </h2>
      <span className="month-line" aria-hidden="true" />
      <span className="month-stats">
        {photos > 0 && (
          <span>
            <Icon name="image" size={13} /> {photos}
          </span>
        )}
        {videos > 0 && (
          <span>
            <Icon name="video" size={13} /> {videos}
          </span>
        )}
        {places > 0 && (
          <span>
            <Icon name="pin" size={13} /> {places} {places === 1 ? 'lugar' : 'lugares'}
          </span>
        )}
      </span>
    </header>
  )
}

/* ───────── Carrusel 3D (coverflow) ───────── */

/** Mezcla las fotos para que cada vez el carrusel cuente la historia en otro orden. */
function shuffle<T>(list: T[]): T[] {
  const a = list.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j]!, a[i]!]
  }
  return a
}

// Con canción, la foto dura su fragmento completo (15 s); el cambio arranca un poco
// antes para que la siguiente canción entre mientras la anterior se apaga.
const CROSSFADE_MS = 1800
const MUSIC_DWELL_MS = CLIP_SECONDS * 1000 - CROSSFADE_MS + 300
const PHOTO_DWELL_MS = 5000

const BURST = Array.from({ length: 14 }, (_, i) => ({
  angle: (i / 14) * 360 + (i % 2 ? 9 : -9),
  dist: 120 + (i % 3) * 55,
  glyph: i % 3 === 0 ? '♥' : i % 3 === 1 ? '✦' : '✧',
}))

function Carousel({
  memories: source,
  onOpen,
  suspended,
}: {
  memories: Memory[]
  onOpen: (id: string) => void
  suspended: boolean
}) {
  const reduced = useReducedMotion()
  const mobileUi = useMobileUi()
  const idsKey = source.map((m) => m.id).join(',')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const memories = useMemo(() => shuffle(source), [idsKey])
  const n = memories.length
  const [active, setActive] = useState(0)
  const [surprise, setSurprise] = useState(0)
  const fadeMs = useRef(CROSSFADE_MS)
  const [playing, setPlaying] = useState(!reduced)
  const drag = useRef<{ x: number; moved: boolean } | null>(null)
  const idle = useRef(performance.now())
  const wheelAt = useRef(0)

  useEffect(() => setActive(0), [n])
  const memoriesRef = useRef(memories)
  memoriesRef.current = memories
  const activeRef = useRef(active)
  activeRef.current = active

  const go = useCallback(
    (dir: number) => {
      idle.current = performance.now()
      fadeMs.current = 1100
      setActive((i) => (((i + dir) % n) + n) % n)
    },
    [n],
  )

  /** Sorpréndeme: salta a un recuerdo al azar (lejos del actual) con una lluvia de destellos. */
  const surpriseMe = useCallback(() => {
    if (n < 2) return
    idle.current = performance.now()
    fadeMs.current = 1300
    // El destino se elige una sola vez (fuera del setState) para que no cambie de foto dos veces
    const i = activeRef.current
    const far = n > 6
    let j = i
    while (j === i || (far && Math.min(Math.abs(j - i), n - Math.abs(j - i)) < 3)) j = Math.floor(Math.random() * n)
    activeRef.current = j
    setActive(j)
    setSurprise((k) => k + 1)
  }, [n])
  useEffect(() => {
    if (!surprise) return
    const t = window.setTimeout(() => setSurprise(0), 1100)
    return () => clearTimeout(t)
  }, [surprise])

  useEffect(() => {
    if (!playing || n < 2) return
    const id = window.setInterval(() => {
      if (drag.current) return
      // con canción, la foto se queda sus 15 s para que la música se disfrute
      if (performance.now() - idle.current < (memoriesRef.current[activeRef.current]?.has_music ? MUSIC_DWELL_MS : PHOTO_DWELL_MS)) return
      idle.current = performance.now()
      fadeMs.current = CROSSFADE_MS
      setActive((i) => (i + 1) % n)
    }, 500)
    return () => clearInterval(id)
  }, [playing, n])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, textarea, [role=dialog]')) return
      if (e.key === 'ArrowLeft') go(-1)
      if (e.key === 'ArrowRight') go(1)
      if (e.key.toLowerCase() === 's') surpriseMe()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [go, surpriseMe])

  const current = memories[active]!

  // La música acompaña a la foto: al pasar a otra, una canción se funde con la siguiente.
  // Si la foto nueva no tiene canción, la anterior se apaga con un fundido (y se cancela la que iba a sonar).
  useEffect(() => {
    if (suspended) return
    if (!current.has_music) {
      stopClip('carousel', fadeMs.current)
      return
    }
    const t = window.setTimeout(() => void playClip('carousel', current.id, current.music_start ?? 0, fadeMs.current), 200)
    return () => clearTimeout(t)
  }, [current.id, current.has_music, current.music_start, suspended])
  useEffect(() => () => stopClip('carousel', 900), [])
  // Precarga las fotos del carrusel (de la más cercana a la más lejana) y las deja
  // decodificadas: al avanzar o saltar, la foto ya está lista y no aparece en blanco.
  const warmed = useRef(new Set<string>())
  useEffect(() => {
    let alive = true
    const order = Array.from({ length: n }, (_, k) => memories[(active + (k % 2 ? (k + 1) / 2 : -k / 2) + n * 4) % n]!)
      .filter((m, i, arr) => m.has_thumb && !warmed.current.has(m.id) && arr.indexOf(m) === i)
    let next = 0
    const worker = async () => {
      while (alive && next < order.length) {
        const m = order[next++]!
        warmed.current.add(m.id)
        const url = await blobUrl(mediaPath(m.id, 'thumb'))
        if (url) {
          const img = new Image()
          img.src = url
          await img.decode().catch(() => {})
          if (img.naturalWidth && !photoRatio.has(m.id)) photoRatio.set(m.id, img.naturalWidth / img.naturalHeight)
        }
      }
    }
    const t = window.setTimeout(() => void Promise.all([worker(), worker(), worker()]), 150)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [active, memories, n])

  useEffect(() => {
    const near = [memories[(active + 1) % n], memories[(active - 1 + n) % n]]
    preloadMusic(near.map((m) => (m?.has_music ? m.id : null)))
  }, [active, memories, n])
  const ambient = useMediaUrl(current.id, 'thumb', current.has_thumb)
  const reach = n >= 7 ? 3 : Math.floor((n - 1) / 2) + (n % 2 === 0 && n > 1 ? 1 : 0)
  // La foto activa horizontal se muestra en una tarjeta más ancha (y las vecinas se apartan)
  const [, bump] = useState(0)
  useEffect(() => {
    const l = () => bump((x) => x + 1)
    ratioListeners.add(l)
    return () => void ratioListeners.delete(l)
  }, [])
  const grow = widen(photoRatio.get(current.id))

  return (
    <section className={`cflow${surprise ? ` is-surprise s${surprise % 2}` : ''}`}>
      <div
        className="cflow-stage"
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, moved: false }
          idle.current = performance.now()
        }}
        onPointerMove={(e) => {
          if (drag.current && Math.abs(e.clientX - drag.current.x) > 8) drag.current.moved = true
        }}
        onPointerUp={(e) => {
          if (!drag.current) return
          const dx = e.clientX - drag.current.x
          if (drag.current.moved && Math.abs(dx) > 30) go(dx < 0 ? 1 : -1)
          drag.current = null
        }}
        onPointerCancel={() => (drag.current = null)}
        onWheel={(e) => {
          const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0
          if (Math.abs(d) < 10 || performance.now() - wheelAt.current < 320) return
          wheelAt.current = performance.now()
          go(d > 0 ? 1 : -1)
        }}
      >
        {ambient && <img className="cflow-ambient" src={ambient} alt="" aria-hidden="true" />}
        {surprise > 0 && !reduced && (
          <div key={surprise} className="cflow-burst" aria-hidden="true">
            {BURST.map((b, i) => (
              <span key={i} style={{ '--a': `${b.angle}deg`, '--r': `${b.dist}px`, animationDelay: `${(i % 4) * 40}ms` } as React.CSSProperties}>
                {b.glyph}
              </span>
            ))}
          </div>
        )}
        <div className="cflow-ring" style={{ '--k': grow } as React.CSSProperties}>
          {memories.map((m, i) => {
            // distancia circular más corta a la foto activa
            let d = i - active
            if (d > n / 2) d -= n
            if (d < -n / 2) d += n
            if (Math.abs(d) > reach + 1) return null
            const abs = Math.abs(d)
            const hidden = abs > reach
            return (
              <button
                key={m.id}
                type="button"
                className={`cflow-card ${d === 0 ? 'is-active' : ''}${hidden ? ' is-off' : ''}`}
                tabIndex={hidden ? -1 : undefined}
                aria-hidden={hidden || undefined}
                style={
                  {
                    '--d': d,
                    '--abs': abs,
                    zIndex: 20 - abs,
                  } as React.CSSProperties
                }
                onClick={() => {
                  if (drag.current?.moved) return
                  if (d === 0) onOpen(m.id)
                  else go(d)
                }}
                aria-label={d === 0 ? `Abrir ${m.title || 'recuerdo'}` : `Ir a ${m.title || 'recuerdo'}`}
              >
                <span className="cflow-face">
                  <CarouselMedia memory={m} />
                  {d === 0 && (
                    <span className="cflow-open">
                      <Icon name="eye" size={15} /> Abrir
                    </span>
                  )}
                </span>
                <CarouselReflection memory={m} />
              </button>
            )
          })}
        </div>
      </div>

      {mobileUi ? (
        <MobileCarouselInfo
          memories={memories}
          active={active}
          playing={playing}
          onGo={go}
          onToggle={() => setPlaying((v) => !v)}
          onSurprise={surpriseMe}
          onOpen={() => onOpen(current.id)}
        />
      ) : (
      <div className="cflow-info glass">
        <div className="cflow-text">
          <span className="cflow-count">
            {active + 1} / {n}
          </span>
          <motion.div
            key={current.id}
            className="cflow-text-body"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
          >
            <h3>{current.title || 'Un momento nuestro'}</h3>
            <p className="cflow-meta">
              <span>
                <Icon name="calendar" size={13} /> {formatDate(current.date)}
              </span>
              {current.location && (
                <span>
                  <Icon name="pin" size={13} /> {current.location}
                </span>
              )}
              {current.music_title && (
                <span>
                  <Icon name="music" size={13} /> {current.music_title}
                </span>
              )}
            </p>
            {current.note && <p className="cflow-note">{current.note}</p>}
          </motion.div>
        </div>
        <div className="cflow-controls">
          <button type="button" className="icon-btn glass" onClick={() => go(-1)} aria-label="Anterior">
            <Icon name="back" />
          </button>
          <button
            type="button"
            className="icon-btn glass"
            onClick={() => setPlaying((v) => !v)}
            aria-label={playing ? 'Pausar' : 'Reproducir'}
            title={playing ? 'Pausar' : 'Pasar solas'}
          >
            <Icon name={playing ? 'pause' : 'play'} />
          </button>
          <button type="button" className="icon-btn glass" onClick={() => go(1)} aria-label="Siguiente">
            <Icon name="next" />
          </button>
          <button
            type="button"
            className="icon-btn glass cflow-surprise"
            onClick={surpriseMe}
            aria-label="Sorpréndeme"
            title="Sorpréndeme (S)"
          >
            <Icon name="sparkle" />
          </button>
          <button type="button" className="btn btn-primary" onClick={() => onOpen(current.id)}>
            <Icon name="eye" size={17} /> Abrir recuerdo
          </button>
        </div>
        <div className="cflow-progress" aria-hidden="true">
          {memories.map((m, i) => (
            <button
              key={m.id}
              type="button"
              tabIndex={-1}
              className={i === active ? 'on' : ''}
              onClick={() => go(i - active)}
            />
          ))}
        </div>
      </div>
      )}
    </section>
  )
}

function StripThumb({ memory }: { memory: Memory }) {
  const url = useMediaUrl(memory.id, 'thumb', memory.has_thumb)
  return url ? <img src={url} alt="" draggable={false} /> : <span className="thumb-empty" />
}

/** App móvil: panel del carrusel tipo reproductor (fecha, canción, tira de fotos y controles) */
function MobileCarouselInfo({
  memories,
  active,
  playing,
  onGo,
  onToggle,
  onSurprise,
  onOpen,
}: {
  memories: Memory[]
  active: number
  playing: boolean
  onGo: (dir: number) => void
  onToggle: () => void
  onSurprise: () => void
  onOpen: () => void
}) {
  const n = memories.length
  const current = memories[active]!
  // tira de 7 miniaturas con la actual al centro
  const span = Math.min(n, 7)
  const half = Math.floor(span / 2)
  const strip = Array.from({ length: span }, (_, i) => {
    const d = i - half
    return { d, m: memories[(((active + d) % n) + n) % n]! }
  })
  return (
    <div className="mc-info glass">
      <div className="mc-top">
        <span className="mc-count">
          {active + 1}
          <small> / {n}</small>
        </span>
        <span className="mc-date">
          <Icon name="calendar" size={12} /> {formatDate(current.date)}
        </span>
        {current.has_music && playing && (
          <span className="mc-eq" aria-label="Sonando">
            <i />
            <i />
            <i />
            <i />
          </span>
        )}
      </div>
      <motion.div
        key={current.id}
        className="mc-body"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        <h3>{current.title || 'Un momento nuestro'}</h3>
        {current.note && <p className="mc-note">{current.note}</p>}
        {(current.location || current.music_title) && (
          <div className="mc-chips">
            {current.location && (
              <span>
                <Icon name="pin" size={11} /> {current.location}
              </span>
            )}
            {current.music_title && (
              <span className="mc-chip-music">
                <Icon name="music" size={11} /> {current.music_title}
              </span>
            )}
          </div>
        )}
      </motion.div>
      <div className="mc-strip" style={{ '--span': span } as React.CSSProperties}>
        {strip.map(({ d, m }) => (
          <button
            key={`${d}-${m.id}`}
            type="button"
            className={`mc-thumb ${d === 0 ? 'on' : ''}`}
            onClick={() => (d === 0 ? onOpen() : onGo(d))}
            aria-label={d === 0 ? 'Abrir recuerdo' : `Ir a ${m.title || 'recuerdo'}`}
          >
            <StripThumb memory={m} />
          </button>
        ))}
      </div>
      <div className="mc-controls">
        <button type="button" className="mc-btn" onClick={onSurprise} aria-label="Sorpréndeme">
          <Icon name="sparkle" size={17} />
        </button>
        <button type="button" className="mc-btn" onClick={() => onGo(-1)} aria-label="Anterior">
          <Icon name="back" size={18} />
        </button>
        <button type="button" className="mc-btn mc-play" onClick={onToggle} aria-label={playing ? 'Pausar' : 'Reproducir'}>
          <Icon name={playing ? 'pause' : 'play'} size={20} />
        </button>
        <button type="button" className="mc-btn" onClick={() => onGo(1)} aria-label="Siguiente">
          <Icon name="next" size={18} />
        </button>
        <button type="button" className="mc-btn" onClick={onOpen} aria-label="Abrir recuerdo">
          <Icon name="eye" size={17} />
        </button>
      </div>
    </div>
  )
}

/* Forma de cada foto (ancho/alto), recordada para que la tarjeta y su reflejo coincidan */
const photoRatio = new Map<string, number>()
const ratioListeners = new Set<() => void>()
const CARD_RATIO = 1 / 1.3
/** Cuánto se ensancha la tarjeta activa para una foto horizontal (1 = normal). */
function widen(ratio: number | undefined) {
  if (!ratio || ratio <= CARD_RATIO * 1.16) return 1
  return Math.min(ratio / CARD_RATIO, 2.3)
}

/**
 * La foto entera, sin recortes: si su forma se parece a la tarjeta la llena;
 * si es horizontal o muy alargada se ve completa sobre un fondo difuminado de sí misma.
 */
function FitPhoto({ id, url }: { id: string; url: string }) {
  const [ratio, setRatio] = useState(() => photoRatio.get(id) ?? 0)
  const fits = ratio > 0 && Math.abs(ratio - CARD_RATIO) / CARD_RATIO < 0.16
  return (
    <>
      {!fits && <img className="cflow-blur" src={url} alt="" draggable={false} />}
      <img
        className={`cflow-img ${fits ? 'fill' : 'whole'}`}
        src={url}
        alt=""
        draggable={false}
        onLoad={(e) => {
          const { naturalWidth: w, naturalHeight: h } = e.currentTarget
          if (!w || !h) return
          if (photoRatio.get(id) !== w / h) {
            photoRatio.set(id, w / h)
            ratioListeners.forEach((l) => l())
          }
          setRatio(w / h)
        }}
      />
    </>
  )
}

function CarouselReflection({ memory }: { memory: Memory }) {
  const url = useMediaUrl(memory.id, 'thumb', memory.has_thumb)
  return <span className="cflow-reflect" aria-hidden="true">{url && <FitPhoto id={memory.id} url={url} />}</span>
}

function CarouselMedia({ memory }: { memory: Memory }) {
  const url = useMediaUrl(memory.id, 'thumb', memory.has_thumb)
  return (
    <>
      {url ? <FitPhoto id={memory.id} url={url} /> : <span className="thumb-empty" />}
      {memory.has_video && (
        <span className="badge ccard-badge">
          <Icon name="play" size={12} />
        </span>
      )}
    </>
  )
}

/* ───────── Línea del tiempo ───────── */

function TimelineItem({
  memory,
  side,
  dayN,
  onOpen,
}: {
  memory: Memory
  side: 'left' | 'right'
  dayN: number | null
  onOpen: () => void
}) {
  const url = useMediaUrl(memory.id, 'thumb', memory.has_thumb)
  const [y, mo, d] = memory.date.split('-').map(Number)
  const dt = new Date(y!, mo! - 1, d!)
  const mon = dt.toLocaleDateString('es-MX', { month: 'short' }).replace('.', '')
  const weekday = dt.toLocaleDateString('es-MX', { weekday: 'long' })
  const ref = useRef<HTMLLIElement>(null)
  // Entra en escena una vez, y se ilumina mientras está en el centro de la pantalla
  const seen = useInView(ref, { once: true, margin: '-80px 0px' })
  const now = useInView(ref, { margin: '-42% 0px -42% 0px' })
  const dir = side === 'left' ? -1 : 1
  return (
    <li ref={ref} className={`tl-item ${side}${now ? ' is-now' : ''}`}>
      <motion.span
        className="tl-date"
        aria-hidden="true"
        initial={{ scale: 0, rotate: -40 }}
        animate={seen ? { scale: 1, rotate: 0 } : undefined}
        transition={{ type: 'spring', stiffness: 260, damping: 14, delay: 0.05 }}
      >
        <b>{d}</b>
        <small>{mon}</small>
        <span className="tl-ripple" />
      </motion.span>
      <motion.span
        className="tl-arm"
        aria-hidden="true"
        style={{ originX: side === 'left' ? 1 : 0 }}
        initial={{ scaleX: 0 }}
        animate={seen ? { scaleX: 1 } : undefined}
        transition={{ duration: 0.45, delay: 0.2, ease: 'easeOut' }}
      />
      <motion.div
        className="tl-card-wrap"
        initial={{ opacity: 0, x: dir * 90, rotateY: dir * -18, filter: 'blur(6px)' }}
        animate={seen ? { opacity: 1, x: 0, rotateY: 0, filter: 'blur(0px)' } : undefined}
        transition={{ type: 'spring', stiffness: 80, damping: 16, delay: 0.15 }}
      >
      <button
        type="button"
        className="tl-card"
        onClick={onOpen}
        onMouseEnter={memory.has_music ? () => hoverStart(memory.id, memory.music_start ?? 0) : undefined}
        onMouseLeave={memory.has_music ? hoverEnd : undefined}
      >
        <span className="tl-photo">
          {url ? <img src={url} alt="" loading="lazy" className={seen ? 'kb' : ''} /> : <span className="thumb-empty" />}
          {memory.has_video && (
            <span className="tl-badge">
              <Icon name="play" size={12} /> Video
            </span>
          )}
          {dayN !== null && dayN >= 0 && (
            <span className="tl-day">
              <Icon name="heart" size={12} /> Día {(dayN + 1).toLocaleString('es-MX')}
            </span>
          )}
        </span>
        <span className="tl-body">
          <small className="tl-when">
            <span className="cap">{weekday}</span> · {formatDate(memory.date)}
          </small>
          <strong>{memory.title || 'Un momento nuestro'}</strong>
          {memory.note && <em>{memory.note}</em>}
          {(memory.location || memory.music_title) && (
            <span className="tl-tags">
              {memory.location && (
                <span>
                  <Icon name="pin" size={12} /> {memory.location}
                </span>
              )}
              {memory.music_title && (
                <span>
                  <Icon name="music" size={12} /> {memory.music_title}
                </span>
              )}
            </span>
          )}
        </span>
      </button>
      </motion.div>
    </li>
  )
}

/** La línea de la historia se va llenando (con un corazón que la recorre) según bajas. */
function TimelineProgress({ target }: { target: React.RefObject<HTMLOListElement | null> }) {
  const { scrollYProgress } = useScroll({ target, offset: ['start 60%', 'end 60%'] })
  const p = useSpring(scrollYProgress, { stiffness: 120, damping: 24, mass: 0.4 })
  const top = useTransform(p, (v) => `${v * 100}%`)
  return (
    <div className="tl-progress" aria-hidden="true">
      <motion.span className="tl-progress-fill" style={{ scaleY: p }} />
      <motion.span className="tl-comet" style={{ top }}>
        <Icon name="heart" size={13} />
      </motion.span>
    </div>
  )
}

/** Historia: capítulos por mes, fecha sobre la línea y el tiempo entre recuerdos. */
function Timeline({
  memories,
  startDate,
  onOpen,
}: {
  memories: Memory[]
  startDate: string | null
  onOpen: (id: string) => void
}) {
  const listRef = useRef<HTMLOListElement>(null)
  const rows: React.ReactNode[] = []
  let month = ''
  let side = 0
  memories.forEach((m, i) => {
    const mk = monthKey(m.date)
    const prev = memories[i - 1]
    if (mk !== month) {
      month = mk
      const count = memories.filter((x) => monthKey(x.date) === mk).length
      rows.push(
        <motion.li
          key={`ch-${mk}`}
          className="tl-chapter"
          initial={{ opacity: 0, scale: 0.6, y: 20 }}
          whileInView={{ opacity: 1, scale: 1, y: 0 }}
          viewport={{ once: true, margin: '-60px' }}
          transition={{ type: 'spring', stiffness: 200, damping: 16 }}
        >
          <span>
            <b>{mk}</b>
            <small>
              {count} {count === 1 ? 'recuerdo' : 'recuerdos'}
            </small>
          </span>
        </motion.li>,
      )
    } else if (prev) {
      const gap = daysBetween(prev.date, m.date)
      if (gap > 0)
        rows.push(
          <li key={`gap-${m.id}`} className="tl-gap">
            <span>{gap === 1 ? 'al día siguiente' : `${gap} días después`}</span>
          </li>,
        )
    }
    rows.push(
      <TimelineItem
        key={m.id}
        memory={m}
        side={side++ % 2 ? 'right' : 'left'}
        dayN={startDate ? daysBetween(startDate, m.date) : null}
        onOpen={() => onOpen(m.id)}
      />,
    )
  })
  const first = memories[0]
  const last = memories[memories.length - 1]
  return (
    <section className="story-line">
      {first && last && (
        <header className="tl-intro">
          <span className="tl-intro-icon">
            <Icon name="timeline" size={18} />
          </span>
          <span>
            <b>Nuestra historia, recuerdo a recuerdo</b>
            <small>
              {memories.length} {memories.length === 1 ? 'momento' : 'momentos'} · {formatDate(first.date)}
              {first.date !== last.date && ` — ${formatDate(last.date)}`}
            </small>
          </span>
        </header>
      )}
      <ol className="timeline" ref={listRef}>
        <TimelineProgress target={listRef} />
        {rows}
      </ol>
      <div className="tl-end">
        <Icon name="heart" size={16} /> Y la historia continúa…
      </div>
    </section>
  )
}

/* ───────── Vista del álbum ───────── */

/* Álbumes ya vistos (o precargados) quedan en memoria: al entrar se muestran al instante
   y los datos frescos del servidor llegan en segundo plano. */
const albumCache = new Map<string, { album: AlbumDetail; memories: Memory[] }>()
const albumInflight = new Map<string, Promise<[AlbumDetail, Memory[]]>>()

function fetchAlbum(id: string) {
  const running = albumInflight.get(id)
  if (running) return running
  const p = Promise.all([getAlbum(id), listMemories(id)])
    .then((r) => {
      albumCache.set(id, { album: r[0], memories: r[1] })
      return r
    })
    .finally(() => albumInflight.delete(id))
  albumInflight.set(id, p)
  return p
}

/** Trae un álbum antes de que la persona lo abra (y las miniaturas de sus primeras fotos). */
export function prefetchAlbum(id: string) {
  if (albumCache.has(id) || albumInflight.has(id)) return
  void fetchAlbum(id)
    .then(([, mems]) => {
      for (const m of mems.slice(0, 12)) if (m.has_thumb) void warmMedia(mediaPath(m.id, 'thumb'))
    })
    .catch(() => {})
}

export function AlbumView({
  albumId,
  user,
  onBack,
  onGone,
  onColor,
  startInvite,
  view,
  query,
  onChrome,
  onActiveMonth,
  preview,
}: {
  preview?: AlbumSummary | null
  startInvite?: boolean
  albumId: string
  user: SessionUser
  onBack: () => void
  onGone: () => void
  onColor: (c: AlbumDetail['color']) => void
  view: AlbumViewMode
  query: string
  onChrome: (c: { kind: AlbumDetail['kind']; show: boolean } | null) => void
  onActiveMonth: (month: string | null) => void
}) {
  const toast = useToast()
  const mobileUi = useMobileUi()
  const [album, setAlbum] = useState<AlbumDetail | null>(() => albumCache.get(albumId)?.album ?? null)
  const [memories, setMemories] = useState<Memory[] | null>(() => albumCache.get(albumId)?.memories ?? null)
  // Descarga en segundo plano las fotos completas del álbum (quedan guardadas en el teléfono):
  // al abrir una, se ve nítida de inmediato en vez de la versión borrosa mientras carga.
  const photosWarm = memories?.map((m) => (m.has_photo && !m.has_video ? m.id : '')).join(',') ?? ''
  useEffect(() => {
    if (!photosWarm) return
    const ids = photosWarm.split(',').filter(Boolean).slice(0, 40)
    let alive = true
    let next = 0
    const worker = async () => {
      while (alive && next < ids.length) await warmMedia(mediaPath(ids[next++]!, 'photo'))
    }
    const t = window.setTimeout(() => void Promise.all([worker(), worker()]), 900)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [photosWarm])
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [editor, setEditor] = useState<{ memory: Memory | null } | null>(null)
  const [people, setPeople] = useState(Boolean(startInvite))
  const [editingAlbum, setEditingAlbum] = useState(false)
  const [menu, setMenu] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menu) return
    const close = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [menu])

  useEffect(() => {
    if (!album || !memories) {
      onChrome(null)
      return
    }
    onChrome({ kind: album.kind, show: memories.length > 0 || album.kind === 'family' })
    return () => onChrome(null)
  }, [album, memories, onChrome])

  const load = useCallback(async () => {
    try {
      const [a, m] = await fetchAlbum(albumId)
      setAlbum(a)
      setMemories(m)
      onColor(a.color)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo abrir el álbum')
    }
  }, [albumId, onColor])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!memories) return []
    if (!q) return memories
    return memories.filter((m) =>
      [m.title, m.note, m.location, m.music_title, m.author_name].some((s) => s?.toLowerCase().includes(q)),
    )
  }, [memories, query])

  // Celular: la galería se arma por tandas (primero lo que se ve, el resto sin congelar la pantalla)
  const [shown, setShown] = useState(() => (mobileUi ? 14 : Infinity))
  useEffect(() => {
    if (!mobileUi || view !== 'gallery' || shown >= filtered.length) return
    const ric = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 60))
    const cancel = window.cancelIdleCallback ?? clearTimeout
    const id = ric(() => setShown((n) => n + 12), { timeout: 250 })
    return () => cancel(id)
  }, [mobileUi, view, shown, filtered.length])

  const groups = useMemo(() => {
    const map = new Map<string, Memory[]>()
    for (const m of filtered.slice(0, shown)) {
      const k = monthKey(m.date)
      map.set(k, [...(map.get(k) ?? []), m])
    }
    return [...map.entries()]
  }, [filtered, shown])

  const chrono = useMemo(() => [...filtered].reverse(), [filtered])
  const order = view === 'timeline' ? chrono : filtered
  const openIndex = openId ? order.findIndex((m) => m.id === openId) : -1
  const open = openIndex >= 0 ? order[openIndex]! : null

  const pinnedMonth = useRef<string | null>(null)
  useEffect(() => {
    if (view !== 'gallery') {
      pinnedMonth.current = null
      onActiveMonth(null)
      return
    }
    const line = 100
    const sync = () => {
      const sections = [...document.querySelectorAll<HTMLElement>('.month[data-month]')]
      let current: string | null = null
      for (const el of sections) {
        if (el.getBoundingClientRect().top <= line) current = el.dataset.month || null
      }
      let next: string | null = null
      if (current) {
        const head = document.querySelector(`.month[data-month="${CSS.escape(current)}"] .month-head`)
        if (head instanceof HTMLElement && head.getBoundingClientRect().bottom < line) next = current
      }
      if (next === pinnedMonth.current) return
      pinnedMonth.current = next
      onActiveMonth(next)
    }
    sync()
    // una sola medición por cuadro (no en cada evento de scroll)
    let raf = 0
    const onScroll = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        sync()
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', onScroll)
      pinnedMonth.current = null
      onActiveMonth(null)
    }
  }, [view, groups, onActiveMonth])

  if (error) {
    return (
      <main className="page center">
        <div className="glass empty">
          <Icon name="alert" size={32} />
          <p>{error}</p>
          <button type="button" className="btn btn-primary" onClick={onBack}>
            Volver a mis álbumes
          </button>
        </div>
      </main>
    )
  }
  if (!album || !memories) return mobileUi ? <AlbumLoader preview={preview} /> : <Spinner label="Abriendo álbum…" />

  const isOwner = album.role === 'owner'
  const perms = album.my_perms ?? (isOwner ? { upload: true, edit: 'all', delete: 'all' } : { upload: true, edit: 'own', delete: 'own' })
  const can = (scope: string, mine: boolean) => scope === 'all' || (scope === 'own' && mine)
  const span = album.first_date && album.last_date ? daysBetween(album.first_date, album.last_date) : 0

  async function onDeleteMemory(m: Memory) {
    if (!confirm('¿Borrar este recuerdo? No se puede deshacer.')) return
    await deleteMemory(m.id)
    setOpenId(null)
    toast('Recuerdo borrado')
    void load()
  }

  async function onDeleteAlbum() {
    setDeleting(true)
    try {
      await deleteAlbum(album!.id)
      toast('Álbum borrado')
      setConfirmDelete(false)
      onGone()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo borrar el álbum', 'error')
    } finally {
      setDeleting(false)
    }
  }

  const heroBack = (
        <button type="button" className="back-btn" onClick={onBack}>
          <Icon name="back" size={18} /> Álbumes
        </button>
  )
  const heroStats = (
            <p className="album-stats">
              <span>
                <Icon name="image" size={15} /> {album.memory_count} {album.memory_count === 1 ? 'recuerdo' : 'recuerdos'}
              </span>
              {album.video_count > 0 && (
                <span>
                  <Icon name="video" size={15} /> {album.video_count} {album.video_count === 1 ? 'video' : 'videos'}
                </span>
              )}
              {album.first_date && (
                <span>
                  <Icon name="calendar" size={15} /> {formatDate(album.first_date, { month: 'short' })}
                  {span > 0 && ` — ${formatDate(album.last_date, { month: 'short' })}`}
                </span>
              )}
            </p>
  )
  const heroActions = (
          <div className="album-hero-side">
            <button type="button" className="avatars" onClick={() => setPeople(true)} title="Personas del álbum">
              {album.members.slice(0, 4).map((m) => (
                <Avatar key={m.id} name={m.name} size={36} src={avatarPath(m)} />
              ))}
              {album.members.length > 4 && <span className="avatar more">+{album.members.length - 4}</span>}
            </button>
            {isOwner && (
              <button type="button" className="btn btn-glass" onClick={() => setPeople(true)}>
                <Icon name="link" size={16} /> Invitar
              </button>
            )}
            <div className="menu-wrap" ref={menuRef}>
              <button
                type="button"
                className={`btn btn-glass btn-options ${menu ? 'active' : ''}`}
                onClick={() => setMenu((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={menu}
              >
                <Icon name="gear" size={16} /> <span className="hide-sm">Opciones</span>
              </button>
              {menu && (
                <motion.div
                  className="menu glass glass-strong"
                  initial={{ opacity: 0, y: -8, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  role="menu"
                >
                  <button type="button" onClick={() => (setPeople(true), setMenu(false))}>
                    <Icon name="users" size={16} /> {isOwner ? 'Personas y permisos' : 'Personas'}
                  </button>
                  {isOwner && (
                    <>
                      <button type="button" onClick={() => (setEditingAlbum(true), setMenu(false))}>
                        <Icon name="edit" size={16} /> Editar álbum
                      </button>
                      <button type="button" className="danger" onClick={() => (setMenu(false), setConfirmDelete(true))}>
                        <Icon name="trash" size={16} /> Borrar álbum
                      </button>
                    </>
                  )}
                </motion.div>
              )}
            </div>
          </div>
  )

  return (
    <main className={`page album-page view-${view}`} style={colorVars(album.color)}>
      {mobileUi ? (
        // en el teléfono las pestañas ya están arriba: la cabecera solo va en la galería (y el árbol)
        view === 'gallery' || view === 'tree' ? (
          <MobileAlbumHead album={album} back={heroBack} actions={heroActions} full={view === 'gallery'} />
        ) : null
      ) : hasStory(album) ? (
        <Together album={album} top={heroBack} actions={heroActions} stats={heroStats} />
      ) : (
        <motion.header
          className="album-hero glass"
          initial={{ opacity: 0, y: 30, rotateX: 12 }}
          animate={{ opacity: 1, y: 0, rotateX: 0 }}
          transition={{ type: 'spring', stiffness: 100, damping: 18 }}
        >
          <div className="story-top">
            {heroBack}
            {heroActions}
          </div>
          <div className="album-hero-compact">
            <span className="kind-pill">
              <Icon name={KINDS[album.kind].icon} size={14} /> {KINDS[album.kind].label}
            </span>
            <h1 className="album-title">{album.name}</h1>
            {heroStats}
          </div>
          {album.description && <p className="lead album-desc">{album.description}</p>}
        </motion.header>
      )}

      {view === 'tree' ? (
        <FamilyTree album={album} meId={user.id} />
      ) : memories.length === 0 ? (
        <motion.div className="glass empty" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}>
          <span className="empty-orb">
            <Icon name="sparkle" size={34} />
          </span>
          <h2>Este álbum está esperando su primer recuerdo</h2>
          <p className="muted">
            {perms.upload
              ? 'Sube una foto o un video corto, con su fecha, lugar y hasta una canción.'
              : 'Cuando suban recuerdos, los verás aquí.'}
          </p>
          {perms.upload && (
            <button type="button" className="btn btn-primary" onClick={() => setEditor({ memory: null })}>
              <Icon name="plus" size={18} /> Agregar recuerdo
            </button>
          )}
          {isOwner && album.members.length === 1 && (
            <button type="button" className="btn btn-ghost" onClick={() => setPeople(true)}>
              <Icon name="link" size={16} /> Invitar a alguien
            </button>
          )}
        </motion.div>
      ) : filtered.length === 0 ? (
        <p className="muted center-text">Nada coincide con “{query}”.</p>
      ) : view === 'gallery' ? (
        groups.map(([month, items]) => (
          <section key={month} className="month" data-month={month}>
            <MonthHeader month={month} items={items} />
            <div className="mosaic">
              {items.map((m, i) => (
                <MemoryCard
                  key={m.id}
                  memory={m}
                  index={i}
                  featured={i === 0 && items.length >= 3}
                  onOpen={() => setOpenId(m.id)}
                  onEdit={can(perms.edit, m.created_by === user.id) ? () => setEditor({ memory: m }) : undefined}
                />
              ))}
            </div>
          </section>
        ))
      ) : view === 'map' ? (
        <Suspense fallback={<Spinner />}>
          <AlbumMap memories={filtered} onOpen={setOpenId} />
        </Suspense>
      ) : view === 'carousel' ? (
        <Carousel memories={filtered} onOpen={setOpenId} suspended={openId !== null} />
      ) : (
        <Timeline memories={chrono} startDate={album.start_date} onOpen={setOpenId} />
      )}

      {mobileUi && (
        <div className="m-dock">
          <motion.button
            type="button"
            className="m-dock-albums"
            onClick={onBack}
            aria-label="Volver a mis álbumes"
            initial={{ scale: 0, y: 20 }}
            animate={{ scale: 1, y: 0 }}
            whileTap={{ scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 260, damping: 18, delay: 0.3 }}
          >
            <Icon name="book" size={21} />
          </motion.button>
          {view !== 'tree' && view !== 'map' && view !== 'carousel' && memories.length > 0 && perms.upload && (
            <motion.button
              type="button"
              className="m-dock-add"
              onClick={() => setEditor({ memory: null })}
              aria-label="Añadir recuerdo"
              initial={{ scale: 0, rotate: -90 }}
              animate={{ scale: 1, rotate: 0 }}
              whileTap={{ scale: 0.92 }}
              transition={{ type: 'spring', stiffness: 260, damping: 18, delay: 0.4 }}
            >
              <Icon name="plus" size={24} />
            </motion.button>
          )}
        </div>
      )}
      {!mobileUi && (view === 'gallery' || view === 'timeline') && memories.length > 0 && perms.upload && (
      <motion.button
        type="button"
        className="fab"
        onClick={() => setEditor({ memory: null })}
        initial={{ scale: 0, rotate: -90 }}
        animate={{ scale: 1, rotate: 0 }}
        whileHover={{ scale: 1.08 }}
        whileTap={{ scale: 0.94 }}
        transition={{ type: 'spring', stiffness: 260, damping: 18, delay: 0.4 }}
      >
        <Icon name="plus" size={22} />
        <span>Añadir recuerdo</span>
      </motion.button>
      )}

      <MemoryViewer
        memory={open}
        list={order}
        index={openIndex}
        onJump={(id) => setOpenId(id)}
        startDate={album.start_date}
        kind={album.kind}
        color={album.color}
        canEdit={Boolean(open && can(perms.edit, open.created_by === user.id))}
        canDelete={Boolean(open && can(perms.delete, open.created_by === user.id))}
        isOwner={isOwner}
        isCover={Boolean(open && album.cover_id === open.id)}
        onClose={() => setOpenId(null)}
        onPrev={openIndex > 0 ? () => setOpenId(order[openIndex - 1]!.id) : null}
        onNext={openIndex >= 0 && openIndex < order.length - 1 ? () => setOpenId(order[openIndex + 1]!.id) : null}
        onEdit={() => {
          setEditor({ memory: open })
          setOpenId(null)
        }}
        onDelete={() => open && onDeleteMemory(open)}
        onSetCover={async () => {
          if (!open) return
          const isCover = album.cover_id === open.id
          await updateAlbum(album.id, { coverMemoryId: isCover ? '' : open.id })
          toast(isCover ? 'Se quitó la portada' : 'Nueva portada del álbum ⭐')
          void load()
        }}
      />

      <MemoryEditor
        open={Boolean(editor)}
        albumId={album.id}
        memory={editor?.memory ?? null}
        onClose={() => setEditor(null)}
        onSaved={() => {
          // Solo se guarda y se cierra: no se abre la foto sola
          setEditor(null)
          void load()
        }}
      />

      <InvitePanel
        open={people}
        album={album}
        meId={user.id}
        onClose={() => setPeople(false)}
        onChanged={load}
        onLeft={onGone}
      />

      {isOwner && (
        <AlbumWizard
          open={editingAlbum}
          user={user}
          onClose={() => setEditingAlbum(false)}
          initial={album}
          onSaved={() => {
            setEditingAlbum(false)
            void load()
          }}
        />
      )}
      <Modal open={confirmDelete} onClose={() => !deleting && setConfirmDelete(false)} label="Borrar álbum">
        <div className="stack center-text">
          <span className="modal-icon big danger-icon">
            <Icon name="trash" size={30} />
          </span>
          <h2 className="confirm-title">¿Borrar “{album.name}”?</h2>
          <p className="muted">
            Se borrarán {album.memory_count} {album.memory_count === 1 ? 'recuerdo' : 'recuerdos'} y nadie podrá volver a
            verlo. Esto no se puede deshacer.
          </p>
          <div className="row-end confirm-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(false)} disabled={deleting}>
              Cancelar
            </button>
            <button type="button" className="btn btn-danger" onClick={onDeleteAlbum} disabled={deleting}>
              {deleting ? <span className="spinner spinner-sm" /> : <Icon name="trash" size={16} />} Sí, borrar
            </button>
          </div>
        </div>
      </Modal>
    </main>
  )
}


/** App móvil: cabecera del álbum con quiénes son, el tiempo juntos en vivo y los datos de su historia */
function MobileAlbumHead({
  album,
  back,
  actions,
  full,
}: {
  album: AlbumDetail
  back: React.ReactNode
  actions: React.ReactNode
  full: boolean
}) {
  const k = KINDS[album.kind]
  const d = album.details ?? {}
  const start = album.start_date
  const started = Boolean(start && start <= todayIso() && album.kind !== 'other')
  const couple = album.kind === 'couple' && Boolean(d.partner_a || d.partner_b)
  const who =
    album.kind === 'family' && d.surname
      ? `Familia ${d.surname}`
      : album.kind === 'friends' && d.group_name
        ? d.group_name
        : null
  const sinceLabel = album.kind === 'couple' ? 'Juntos desde' : album.kind === 'friends' ? 'Amigos desde' : 'Desde'
  const facts: { icon: string; label: string; value: string }[] = []
  if (start) facts.push({ icon: 'calendar', label: started ? sinceLabel : 'Empieza', value: formatDate(start) })
  if (d.nickname) facts.push({ icon: 'sparkle', label: 'De cariño', value: d.nickname })
  if (d.first_place) facts.push({ icon: 'pin', label: album.kind === 'couple' ? 'Primera cita' : 'Se conocieron en', value: d.first_place })
  if (d.our_song) facts.push({ icon: 'music', label: 'Nuestra canción', value: d.our_song })
  if (d.origin) facts.push({ icon: 'pin', label: 'De dónde somos', value: d.origin })
  facts.push({ icon: 'image', label: 'Recuerdos', value: album.memory_count.toLocaleString('es-MX') })
  const quote = d.how_met || d.motto

  return (
    <header className={`m-ahead glass ${full ? 'is-full' : ''}`}>
      <div className="m-ahead-row">
        {back}
        {actions}
      </div>
      {full && (
        <>
          <div className="m-id">
            {couple ? <HeartEmblem a={d.partner_a} b={d.partner_b} /> : (
              <span className="m-id-icon">
                <Icon name={k.icon} size={26} />
              </span>
            )}
            <div className="m-id-text">
              <span className="m-ahead-kind">
                <Icon name={k.icon} size={11} /> {k.label}
              </span>
              {couple && (
                <p className="m-id-names">
                  <span>{niceName(d.partner_a) || '—'}</span>
                  <em>&amp;</em>
                  <span>{niceName(d.partner_b) || '—'}</span>
                </p>
              )}
              <strong className="m-ahead-name">{album.name}</strong>
              {who && <small className="m-id-who">{who}</small>}
            </div>
          </div>
          {started && <TogetherClock start={start!} kind={album.kind} label={k.togetherLabel} />}
          <ul className="m-facts">
            {facts.map((f) => (
              <li key={f.label}>
                <span className="m-fact-icon">
                  <Icon name={f.icon} size={12} />
                </span>
                <span>
                  <small>{f.label}</small>
                  <b>{f.value}</b>
                </span>
              </li>
            ))}
          </ul>
          {quote && (
            <blockquote className="m-quote">
              <Icon name="quote" size={13} /> {quote}
            </blockquote>
          )}
        </>
      )}
    </header>
  )
}

/** Tiempo juntos en vivo: total de días, desglose, reloj y cuenta para el próximo aniversario */
function TogetherClock({ start, kind, label }: { start: string; kind: AlbumDetail['kind']; label: string }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])
  const e = elapsed(start, now)
  const anniv = nextAnniversary(start, now)
  const pad = (n: number) => String(n).padStart(2, '0')
  const parts = [
    e.years > 0 && `${e.years} ${e.years === 1 ? 'año' : 'años'}`,
    e.months > 0 && `${e.months} ${e.months === 1 ? 'mes' : 'meses'}`,
    `${e.days} ${e.days === 1 ? 'día' : 'días'}`,
  ].filter(Boolean)
  const annivWord = kind === 'couple' ? 'aniversario' : kind === 'friends' ? 'año de amistad' : 'año juntos'
  return (
    <div className="m-clock">
      <div className="m-clock-main">
        <span className="m-clock-label">
          <i className="m-live" /> Tiempo {label}
        </span>
        <span className="m-clock-total">
          <b>{e.totalDays.toLocaleString('es-MX')}</b> {e.totalDays === 1 ? 'día' : 'días'}
        </span>
        <span className="m-clock-parts">{parts.join(' · ')}</span>
        <span className="m-clock-time" aria-label="horas, minutos y segundos">
          {[pad(e.hours), pad(e.minutes), pad(e.seconds)].map((v, i) => (
            <span key={i}>
              <b>{v}</b>
              <small>{['h', 'min', 's'][i]}</small>
            </span>
          ))}
        </span>
      </div>
      <div className="m-clock-anniv">
        <Ring fraction={1 - anniv.daysLeft / 365} size={86} stroke={8}>
          {anniv.daysLeft === 0 ? (
            <strong className="orb-days">🎉</strong>
          ) : (
            <>
              <strong className="orb-days">{anniv.daysLeft}</strong>
              <small className="orb-unit">{anniv.daysLeft === 1 ? 'día' : 'días'}</small>
            </>
          )}
        </Ring>
        <small>
          {anniv.daysLeft === 0 ? `¡Hoy cumplen ${anniv.number}!` : `para su ${anniv.number}.º ${annivWord}`}
        </small>
      </div>
    </div>
  )
}
