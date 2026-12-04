import { AnimatePresence, motion } from 'framer-motion'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { blobUrl, mediaPath } from '../api'
import { googleMapsLink } from '../geo'
import { avatarPath, daysBetween, formatDate, mapsLink, todayIso, useMediaUrl } from '../lib'
import type { AlbumKind, Memory } from '../types'
import { Avatar, Icon, useScrollLock } from './ui'

const MiniMap = lazy(() => import('./Maps').then((m) => ({ default: m.MiniMap })))

function MusicPlayer({ src, title, autoPlay }: { src: string; title: string; autoPlay: boolean }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [t, setT] = useState(0)
  const [d, setD] = useState(0)

  useEffect(() => {
    const a = audio.current
    if (!a || !autoPlay) return
    a.volume = 0.8
    a.play().catch(() => setPlaying(false))
  }, [src, autoPlay])

  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

  return (
    <div className={`player glass ${playing ? 'playing' : ''}`}>
      <audio
        ref={audio}
        src={src}
        loop
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setD(e.currentTarget.duration)}
      />
      <button
        type="button"
        className="player-btn"
        onClick={() => (playing ? audio.current?.pause() : audio.current?.play())}
        aria-label={playing ? 'Pausar música' : 'Reproducir música'}
      >
        <Icon name={playing ? 'pause' : 'play'} size={18} />
      </button>
      <div className="player-info">
        <span className="player-title">
          <span className="eq" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          {title || 'Canción del recuerdo'}
        </span>
        <input
          type="range"
          min={0}
          max={d || 0}
          step={0.1}
          value={t}
          onChange={(e) => {
            if (audio.current) audio.current.currentTime = Number(e.target.value)
          }}
          aria-label="Posición"
        />
      </div>
      <small className="player-time">
        {fmt(t)} / {fmt(d)}
      </small>
    </div>
  )
}

/** Monta su contenido un momento después: la foto carga primero. */
function Later({ ms, children }: { ms: number; children: React.ReactNode }) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setReady(true), ms)
    return () => clearTimeout(t)
  }, [ms])
  return ready ? <>{children}</> : null
}

function StripThumb({ m, active, onClick }: { m: Memory; active: boolean; onClick: () => void }) {
  const url = useMediaUrl(m.id, 'thumb', Boolean(m.has_thumb))
  return (
    <button type="button" className={`strip-item ${active ? 'active' : ''}`} onClick={onClick} title={m.title || formatDate(m.date)}>
      {url ? <img src={url} alt="" draggable={false} /> : <span className="thumb-empty" />}
      {m.has_video && (
        <span className="strip-badge">
          <Icon name="play" size={10} />
        </span>
      )}
    </button>
  )
}

function Strip({ list, index, onJump }: { list: Memory[]; index: number; onJump: (id: string, dir: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ left: false, right: false })

  const measure = () => {
    const el = ref.current
    if (!el) return
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 })
  }

  // Centra la foto activa moviendo solo la tira (no la página)
  useEffect(() => {
    const el = ref.current
    const item = el?.querySelector<HTMLElement>('.strip-item.active')
    if (!el || !item) return
    el.scrollTo({ left: item.offsetLeft - el.clientWidth / 2 + item.offsetWidth / 2, behavior: 'smooth' })
  }, [index])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    measure()
    // La rueda del ratón desplaza la tira de lado
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      e.preventDefault()
      el.scrollBy({ left: e.deltaY })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => {
      el.removeEventListener('wheel', wheel)
      ro.disconnect()
    }
  }, [list.length])

  const page = (dir: number) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: 'smooth' })

  return (
    <div className={`strip-wrap ${edges.left ? 'fade-l' : ''} ${edges.right ? 'fade-r' : ''}`}>
      {edges.left && (
        <button type="button" className="strip-arrow left" onClick={() => page(-1)} aria-label="Anteriores">
          <Icon name="back" size={14} />
        </button>
      )}
      <div className="strip" ref={ref} onScroll={measure}>
        {list.map((m, i) => (
          <StripThumb key={m.id} m={m} active={i === index} onClick={() => onJump(m.id, i > index ? 1 : -1)} />
        ))}
      </div>
      {edges.right && (
        <button type="button" className="strip-arrow right" onClick={() => page(1)} aria-label="Siguientes">
          <Icon name="next" size={14} />
        </button>
      )}
    </div>
  )
}

export function MemoryViewer({
  memory,
  canManage,
  isOwner,
  isCover,
  onClose,
  onPrev,
  onNext,
  onEdit,
  onDelete,
  onSetCover,
  list = [],
  index = -1,
  onJump,
  startDate,
  kind,
}: {
  list?: Memory[]
  index?: number
  onJump?: (id: string) => void
  startDate?: string | null
  kind?: AlbumKind
  memory: Memory | null
  canManage: boolean
  isOwner: boolean
  isCover: boolean
  onClose: () => void
  onPrev: (() => void) | null
  onNext: (() => void) | null
  onEdit: () => void
  onDelete: () => void
  onSetCover: () => void
}) {
  const photo = useMediaUrl(memory?.id, 'photo', Boolean(memory?.has_photo && !memory?.has_video))
  const thumb = useMediaUrl(memory?.id, 'thumb', Boolean(memory?.has_thumb))
  const video = useMediaUrl(memory?.id, 'video', Boolean(memory?.has_video))
  const music = useMediaUrl(memory?.id, 'music', Boolean(memory?.has_music))

  // Precarga la foto anterior y la siguiente: pasar de una a otra es instantáneo
  useEffect(() => {
    if (!memory || index < 0) return
    const t = setTimeout(() => {
      for (const n of [list[index + 1], list[index - 1], list[index + 2]])
        if (n?.has_photo && !n.has_video) void blobUrl(mediaPath(n.id, 'photo'))
    }, 250)
    return () => clearTimeout(t)
  }, [memory, index, list])
  const [dir, setDir] = useState(0)
  useScrollLock(Boolean(memory))

  useEffect(() => {
    if (!memory) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft' && onPrev) {
        setDir(-1)
        onPrev()
      }
      if (e.key === 'ArrowRight' && onNext) {
        setDir(1)
        onNext()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [memory, onClose, onPrev, onNext])

  const date = memory?.date ?? null
  const ago = date ? daysBetween(date, todayIso()) : null
  const sinceStart = date && startDate && date >= startDate ? daysBetween(startDate, date) : null
  const togetherWord = kind === 'friends' ? 'de amistad' : kind === 'family' ? 'en familia' : 'juntos'
  const weekday = date
    ? (() => {
        const [y, m, dd] = date.slice(0, 10).split('-').map(Number)
        return new Date(y!, m! - 1, dd!).toLocaleDateString('es-MX', { weekday: 'long' })
      })()
    : ''

  return createPortal(
    <AnimatePresence>
      {memory && (
        <motion.div
          className="viewer-scrim"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          {thumb && <img className="viewer-ambient" src={thumb} alt="" aria-hidden="true" />}
          <button type="button" className="modal-close viewer-close" onClick={onClose} aria-label="Cerrar">
            <Icon name="close" />
          </button>
          {onPrev && (
            <button
              type="button"
              className="viewer-nav prev glass"
              onClick={() => {
                setDir(-1)
                onPrev()
              }}
              aria-label="Anterior"
            >
              <Icon name="back" />
            </button>
          )}
          {onNext && (
            <button
              type="button"
              className="viewer-nav next glass"
              onClick={() => {
                setDir(1)
                onNext()
              }}
              aria-label="Siguiente"
            >
              <Icon name="next" />
            </button>
          )}

          <AnimatePresence mode="wait" custom={dir}>
            <motion.article
              key={memory.id}
              className="viewer glass glass-strong"
              custom={dir}
              initial={{ opacity: 0, rotateY: dir * 35, x: dir * 120, scale: 0.92 }}
              animate={{ opacity: 1, rotateY: 0, x: 0, scale: 1 }}
              exit={{ opacity: 0, rotateY: dir * -35, x: dir * -120, scale: 0.92 }}
              transition={{ type: 'spring', stiffness: 200, damping: 26 }}
            >
              <div className="viewer-media">
                {memory.has_video ? (
                  video ? (
                    <video
                      src={video}
                      controls
                      autoPlay
                      playsInline
                      loop
                      muted={memory.has_music}
                      poster={thumb ?? undefined}
                    />
                  ) : (
                    thumb && <img src={thumb} alt="" className="loading-blur" />
                  )
                ) : (
                  (photo || thumb) && (
                    <img src={photo ?? thumb!} alt={memory.title} className={photo ? '' : 'loading-blur'} />
                  )
                )}
              </div>
              <div className="viewer-info">
                <div className="viewer-chips">
                  {list.length > 1 && index >= 0 && (
                    <span className="viewer-count">
                      {index + 1} / {list.length}
                    </span>
                  )}
                  <span className="chip glass">
                    <Icon name="calendar" size={14} /> {formatDate(memory.date)}
                  </span>
                </div>

                <div className="viewer-body">
                {memory.title && <h2 className="viewer-title">{memory.title}</h2>}
                {memory.note && <p className="viewer-note">{memory.note}</p>}

                <div className="moment">
                  {sinceStart !== null && (
                    <div className="moment-item main">
                      <span className="moment-icon">
                        <Icon name="heart" size={16} />
                      </span>
                      <span>
                        <small>Ese día llevaban</small>
                        <b>
                          {sinceStart === 0
                            ? '¡Su primer día!'
                            : `${sinceStart.toLocaleString('es-MX')} ${sinceStart === 1 ? 'día' : 'días'} ${togetherWord}`}
                        </b>
                      </span>
                    </div>
                  )}
                  {ago !== null && ago >= 0 && (
                    <div className="moment-item">
                      <span className="moment-icon">
                        <Icon name="clock" size={16} />
                      </span>
                      <span>
                        <small>Fue hace</small>
                        <b>
                          {ago === 0 ? 'hoy' : `${ago.toLocaleString('es-MX')} ${ago === 1 ? 'día' : 'días'}`}
                        </b>
                      </span>
                    </div>
                  )}
                  {weekday && (
                    <div className="moment-item">
                      <span className="moment-icon">
                        <Icon name="calendar" size={16} />
                      </span>
                      <span>
                        <small>Era</small>
                        <b className="cap">{weekday}</b>
                      </span>
                    </div>
                  )}
                  {memory.lat !== null && memory.lng !== null ? (
                    <div className="moment-place wide">
                      <div className="moment-map">
                        <Later key={memory.id} ms={450}>
                          <Suspense fallback={null}>
                            <MiniMap lat={memory.lat} lng={memory.lng} />
                          </Suspense>
                        </Later>
                      </div>
                      <a
                        className="moment-item link"
                        href={googleMapsLink(memory.lat, memory.lng)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <span className="moment-icon">
                          <Icon name="pin" size={16} />
                        </span>
                        <span>
                          <small>Lugar</small>
                          <b>{memory.location || 'Ubicación guardada'}</b>
                        </span>
                        <span className="moment-go">
                          Abrir <Icon name="next" size={12} />
                        </span>
                      </a>
                    </div>
                  ) : (
                    memory.location && (
                      <a className="moment-item link wide" href={mapsLink(memory.location)} target="_blank" rel="noreferrer">
                        <span className="moment-icon">
                          <Icon name="pin" size={16} />
                        </span>
                        <span>
                          <small>Lugar</small>
                          <b>{memory.location}</b>
                        </span>
                        <span className="moment-go">
                          Ver mapa <Icon name="next" size={12} />
                        </span>
                      </a>
                    )
                  )}
                </div>

                {music && <MusicPlayer src={music} title={memory.music_title} autoPlay />}
                </div>

                {list.length > 1 && onJump && (
                  <div className="viewer-strip">
                    <small className="viewer-strip-label">Más recuerdos de este álbum</small>
                    <Strip
                      list={list}
                      index={index}
                      onJump={(id, d) => {
                        setDir(d)
                        onJump(id)
                      }}
                    />
                  </div>
                )}

                <div className="viewer-foot">
                  <span className="viewer-author">
                    <Avatar name={memory.author_name} size={28} src={avatarPath({ id: memory.created_by, has_avatar: memory.author_has_avatar, avatar_v: memory.author_avatar_v })} />
                    <small>Subido por {memory.author_name}</small>
                  </span>
                  <span className="viewer-actions">
                    {isOwner && (
                      <button
                        type="button"
                        className={`btn btn-ghost btn-sm cover-toggle ${isCover ? 'on' : ''}`}
                        onClick={onSetCover}
                        title={isCover ? 'Quitar de portada' : 'Usar como portada del álbum'}
                      >
                        <Icon name="star" size={15} /> {isCover ? 'Es la portada' : 'Poner de portada'}
                      </button>
                    )}
                    {canManage && (
                      <>
                        <button type="button" className="icon-btn" onClick={onEdit} title="Editar">
                          <Icon name="edit" size={18} />
                        </button>
                        <button type="button" className="icon-btn danger" onClick={onDelete} title="Borrar">
                          <Icon name="trash" size={18} />
                        </button>
                      </>
                    )}
                  </span>
                </div>
              </div>
            </motion.article>
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
