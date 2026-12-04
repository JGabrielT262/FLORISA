import { motion, useMotionValue, useSpring, useTransform, type MotionValue } from 'framer-motion'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { deleteAlbum, deleteMemory, getAlbum, listMemories, updateAlbum } from '../api'
import { avatarPath, colorVars, daysBetween, KINDS, formatDate, monthKey, useMediaUrl, useReducedMotion } from '../lib'
import type { AlbumDetail, Memory, SessionUser } from '../types'
import { AlbumWizard } from './AlbumWizard'
import { FamilyTree } from './FamilyTree'
import { hasStory, Together } from './Together'
import { InvitePanel } from './InvitePanel'
import { MemoryEditor } from './MemoryEditor'
import { MemoryViewer } from './MemoryViewer'
import { Avatar, Icon, Modal, Spinner, Tilt, useToast } from './ui'

const AlbumMap = lazy(() => import('./Maps').then((m) => ({ default: m.AlbumMap })))

type View = 'gallery' | 'carousel' | 'timeline' | 'map' | 'tree'

/* ───────── Tarjeta de recuerdo ───────── */

function MemoryCard({
  memory,
  onOpen,
  index,
  featured = false,
}: {
  memory: Memory
  onOpen: () => void
  index: number
  featured?: boolean
}) {
  const url = useMediaUrl(memory.id, 'thumb', memory.has_thumb)
  const [ratio, setRatio] = useState<number | null>(null)
  const shape = featured ? 'feat' : ratio === null ? 'tall' : ratio > 1.2 ? 'wide' : ratio < 0.85 ? 'tall' : 'square'
  const [y, mo, d] = memory.date.split('-').map(Number)
  const mon = new Date(y!, mo! - 1, d!).toLocaleDateString('es-MX', { month: 'short' }).replace('.', '')
  return (
    <motion.div
      className={`mcard-slot ${shape}`}
      initial={{ opacity: 0, y: 40, scale: 0.96 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ type: 'spring', stiffness: 110, damping: 18, delay: (index % 8) * 0.04 }}
    >
      <Tilt className="mcard" max={featured ? 5 : 8} onClick={onOpen}>
        <button type="button" className="mcard-btn" aria-label={memory.title || formatDate(memory.date)}>
          <span className="mcard-media">
            {url ? (
              <img
                src={url}
                alt=""
                draggable={false}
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
    </motion.div>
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

/* ───────── Carrusel 3D ───────── */

function CarouselCard({
  memory,
  angle,
  radius,
  rotation,
  onClick,
}: {
  memory: Memory
  angle: number
  radius: number
  rotation: MotionValue<number>
  onClick: () => void
}) {
  const url = useMediaUrl(memory.id, 'thumb', memory.has_thumb)
  // Brillo según qué tan de frente está la tarjeta
  const light = useTransform(rotation, (r) => {
    const rel = (((angle + r) % 360) + 540) % 360 - 180
    return 0.35 + 0.65 * Math.max(0, Math.cos((rel * Math.PI) / 180))
  })
  const filter = useTransform(light, (l) => `brightness(${l})`)
  return (
    <motion.button
      type="button"
      className="ccard"
      style={{ transform: `rotateY(${angle}deg) translateZ(${radius}px)`, filter }}
      onClick={onClick}
      aria-label={memory.title || formatDate(memory.date)}
    >
      {url ? <img src={url} alt="" draggable={false} /> : <span className="thumb-empty" />}
      {memory.has_video && (
        <span className="badge glass ccard-badge">
          <Icon name="play" size={12} />
        </span>
      )}
      <span className="ccard-caption">
        <strong>{memory.title || formatDate(memory.date, { month: 'short' })}</strong>
        {memory.title && <small>{formatDate(memory.date, { month: 'short' })}</small>}
      </span>
    </motion.button>
  )
}

function Carousel({ memories, onOpen }: { memories: Memory[]; onOpen: (id: string) => void }) {
  const reduced = useReducedMotion()
  const n = memories.length
  const step = 360 / Math.max(n, 1)
  const cardW = 220
  const radius = n <= 2 ? 260 : Math.max(280, Math.round(cardW / 2 / Math.tan(Math.PI / n)) + 40)
  const target = useMotionValue(0)
  const rotation = useSpring(target, { stiffness: 60, damping: 18 })
  const ringTransform = useTransform(rotation, (r) => `translateZ(${-radius}px) rotateY(${r}deg)`)
  const drag = useRef<{ x: number; start: number; moved: boolean } | null>(null)
  const idle = useRef(0)

  useEffect(() => {
    if (reduced || n < 3) return
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = now - last
      last = now
      if (!drag.current && now - idle.current > 3500) target.set(target.get() - dt * 0.006)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [n, reduced, target])

  const snap = (to: number) => {
    idle.current = performance.now()
    target.set(Math.round(to / step) * step)
  }
  const frontIndex = () => {
    const r = Math.round(-target.get() / step)
    return ((r % n) + n) % n
  }

  return (
    <div
      className="carousel"
      onPointerDown={(e) => {
        drag.current = { x: e.clientX, start: target.get(), moved: false }
        idle.current = performance.now()
      }}
      onPointerMove={(e) => {
        if (!drag.current) return
        const dx = e.clientX - drag.current.x
        if (Math.abs(dx) > 5) drag.current.moved = true
        target.set(drag.current.start + dx * 0.35)
      }}
      onPointerUp={() => {
        if (drag.current?.moved) snap(target.get())
        setTimeout(() => (drag.current = null))
      }}
      onPointerLeave={() => {
        if (drag.current?.moved) snap(target.get())
        drag.current = null
      }}
      onWheel={(e) => {
        idle.current = performance.now()
        snap(target.get() - Math.sign(e.deltaY || e.deltaX) * step)
      }}
    >
      <div className="carousel-stage">
        <motion.div className="carousel-ring" style={{ transform: ringTransform }}>
          {memories.map((m, i) => (
            <CarouselCard
              key={m.id}
              memory={m}
              angle={i * step}
              radius={radius}
              rotation={rotation}
              onClick={() => {
                if (drag.current?.moved) return
                if (frontIndex() === i) onOpen(m.id)
                else {
                  // girar por el camino más corto hasta esta tarjeta
                  const cur = target.get()
                  let delta = (-i * step - cur) % 360
                  if (delta > 180) delta -= 360
                  if (delta < -180) delta += 360
                  snap(cur + delta)
                }
              }}
            />
          ))}
        </motion.div>
      </div>
      <div className="carousel-floor" />
      <div className="carousel-controls">
        <button type="button" className="icon-btn glass" onClick={() => snap(target.get() + step)} aria-label="Anterior">
          <Icon name="back" />
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => onOpen(memories[frontIndex()]!.id)}
        >
          Abrir recuerdo
        </button>
        <button type="button" className="icon-btn glass" onClick={() => snap(target.get() - step)} aria-label="Siguiente">
          <Icon name="next" />
        </button>
      </div>
    </div>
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
  return (
    <motion.li
      className={`tl-item ${side}`}
      initial={{ opacity: 0, y: 40, rotateY: side === 'left' ? 14 : -14 }}
      whileInView={{ opacity: 1, y: 0, rotateY: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ type: 'spring', stiffness: 90, damping: 18 }}
    >
      <span className="tl-date" aria-hidden="true">
        <b>{d}</b>
        <small>{mon}</small>
      </span>
      <span className="tl-arm" aria-hidden="true" />
      <button type="button" className="tl-card" onClick={onOpen}>
        <span className="tl-photo">
          {url ? <img src={url} alt="" loading="lazy" /> : <span className="thumb-empty" />}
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
    </motion.li>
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
        <li key={`ch-${mk}`} className="tl-chapter">
          <span>
            <b>{mk}</b>
            <small>
              {count} {count === 1 ? 'recuerdo' : 'recuerdos'}
            </small>
          </span>
        </li>,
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
      <ol className="timeline">{rows}</ol>
      <div className="tl-end">
        <Icon name="heart" size={16} /> Y la historia continúa…
      </div>
    </section>
  )
}

/* ───────── Vista del álbum ───────── */

export function AlbumView({
  albumId,
  user,
  onBack,
  onGone,
  onColor,
  startInvite,
}: {
  startInvite?: boolean
  albumId: string
  user: SessionUser
  onBack: () => void
  onGone: () => void
  onColor: (c: AlbumDetail['color']) => void
}) {
  const toast = useToast()
  const [album, setAlbum] = useState<AlbumDetail | null>(null)
  const [memories, setMemories] = useState<Memory[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<View>('gallery')
  const [query, setQuery] = useState('')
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

  const load = useCallback(async () => {
    try {
      const [a, m] = await Promise.all([getAlbum(albumId), listMemories(albumId)])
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

  const groups = useMemo(() => {
    const map = new Map<string, Memory[]>()
    for (const m of filtered) {
      const k = monthKey(m.date)
      map.set(k, [...(map.get(k) ?? []), m])
    }
    return [...map.entries()]
  }, [filtered])

  const chrono = useMemo(() => [...filtered].reverse(), [filtered])
  const order = view === 'timeline' ? chrono : filtered
  const openIndex = openId ? order.findIndex((m) => m.id === openId) : -1
  const open = openIndex >= 0 ? order[openIndex]! : null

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
  if (!album || !memories) return <Spinner label="Abriendo álbum…" />

  const isOwner = album.role === 'owner'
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
            <button type="button" className="btn btn-primary btn-add-top" onClick={() => setEditor({ memory: null })}>
              <Icon name="plus" size={17} /> <span>Agregar recuerdo</span>
            </button>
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
                    <Icon name="users" size={16} /> Personas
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
    <main className="page album-page" style={colorVars(album.color)}>
      {hasStory(album) ? (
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

      {(memories.length > 0 || album.kind === 'family') && (
        <div className="toolbar glass">
          <div className="segmented">
            {(
              [
                ['gallery', 'grid', 'Galería'],
                ['carousel', 'orbit', 'Carrusel 3D'],
                ['timeline', 'timeline', 'Historia'],
                ['map', 'pin', 'Mapa'],
                ...(album.kind === 'family' ? ([['tree', 'tree', 'Árbol']] as const) : []),
              ] as const
            ).map(([v, icon, label]) => (
              <button key={v} type="button" className={view === v ? 'active' : ''} onClick={() => setView(v)}>
                {view === v && <motion.span layoutId="seg-pill" className="tab-pill" />}
                <span>
                  <Icon name={icon} size={16} /> <span className="hide-sm">{label}</span>
                </span>
              </button>
            ))}
          </div>
          <label className="search">
            <Icon name="sparkle" size={16} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar recuerdos, lugares…" />
          </label>
        </div>
      )}

      {view === 'tree' ? (
        <FamilyTree album={album} meId={user.id} />
      ) : memories.length === 0 ? (
        <motion.div className="glass empty" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}>
          <span className="empty-orb">
            <Icon name="sparkle" size={34} />
          </span>
          <h2>Este álbum está esperando su primer recuerdo</h2>
          <p className="muted">Sube una foto o un video corto, con su fecha, lugar y hasta una canción.</p>
          <button type="button" className="btn btn-primary" onClick={() => setEditor({ memory: null })}>
            <Icon name="plus" size={18} /> Agregar recuerdo
          </button>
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
          <section key={month} className="month">
            <MonthHeader month={month} items={items} />
            <div className="mosaic">
              {items.map((m, i) => (
                <MemoryCard
                  key={m.id}
                  memory={m}
                  index={i}
                  featured={i === 0 && items.length >= 3}
                  onOpen={() => setOpenId(m.id)}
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
        <Carousel memories={filtered} onOpen={setOpenId} />
      ) : (
        <Timeline memories={chrono} startDate={album.start_date} onOpen={setOpenId} />
      )}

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

      <MemoryViewer
        memory={open}
        list={order}
        index={openIndex}
        onJump={(id) => setOpenId(id)}
        startDate={album.start_date}
        kind={album.kind}
        canManage={Boolean(open && (isOwner || open.created_by === user.id))}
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

