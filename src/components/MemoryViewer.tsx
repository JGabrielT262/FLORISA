import { AnimatePresence, motion } from 'framer-motion'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { blobUrl, markSeen, mediaPath } from '../api'
import { CLIP_SECONDS, clipProgress, pauseClip, playClip, preloadMusic, resume, stopClip, useMusic } from '../music'
import { googleMapsLink } from '../geo'
import { avatarPath, daysBetween, formatDate, mapsLink, todayIso, useMediaUrl } from '../lib'
import { useMobileUi } from '../mobile'
import { createShareFile, shareFile } from '../share'
import type { AlbumColor, AlbumKind, Memory } from '../types'
import { Avatar, Icon, useScrollLock, useToast } from './ui'

const MiniMap = lazy(() => import('./Maps').then((m) => ({ default: m.MiniMap })))

function MusicPlayer({ memoryId, start, title }: { memoryId: string; start: number; title: string }) {
  const music = useMusic()
  const [p, setP] = useState(0)
  const mine = music.memoryId === memoryId
  const playing = mine && music.playing

  // Suena al abrir (con fundido) y se apaga al cerrar
  useEffect(() => {
    void playClip('viewer', memoryId, start)
    return () => stopClip('viewer')
  }, [memoryId, start])

  useEffect(() => {
    let raf = 0
    const tick = () => {
      setP(clipProgress())
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  const secs = Math.round(p * CLIP_SECONDS)
  return (
    <div className={`player glass ${playing ? 'playing' : ''}`}>
      <button
        type="button"
        className="player-btn"
        onClick={() => (playing ? pauseClip() : mine ? resume() : void playClip('viewer', memoryId, start))}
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
        <span className="player-bar" aria-hidden="true">
          <span style={{ width: `${(mine ? p : 0) * 100}%` }} />
        </span>
      </div>
      <small className="player-time">0:{String(mine ? secs : 0).padStart(2, '0')} / 0:{CLIP_SECONDS}</small>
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
  canEdit,
  canDelete,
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
  color,
}: {
  color?: AlbumColor
  list?: Memory[]
  index?: number
  onJump?: (id: string) => void
  startDate?: string | null
  kind?: AlbumKind
  memory: Memory | null
  canEdit: boolean
  canDelete: boolean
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

  // Precarga la foto anterior y la siguiente: pasar de una a otra es instantáneo
  useEffect(() => {
    if (!memory || index < 0) return
    const t = setTimeout(() => {
      for (const n of [list[index + 1], list[index - 1], list[index + 2]])
        if (n?.has_photo && !n.has_video) void blobUrl(mediaPath(n.id, 'photo'))
      preloadMusic([list[index + 1], list[index - 1]].map((n) => (n?.has_music ? n.id : null)))
    }, 250)
    return () => clearTimeout(t)
  }, [memory, index, list])
  // historial: quienes comparten el álbum ven que abriste este recuerdo
  const seenId = memory?.id
  useEffect(() => {
    if (!seenId) return
    const t = setTimeout(() => void markSeen(seenId), 1200)
    return () => clearTimeout(t)
  }, [seenId])
  const [dir, setDir] = useState(0)
  const mobileUi = useMobileUi()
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

  if (mobileUi)
    return createPortal(
      <AnimatePresence>
        {memory && (
          <MobileViewer
            key="mv"
            memory={memory}
            photo={photo}
            thumb={thumb}
            video={video}
            index={index}
            total={list.length}
            sinceStart={sinceStart}
            togetherWord={togetherWord}
            color={color}
            canEdit={canEdit}
            canDelete={canDelete}
            isOwner={isOwner}
            isCover={isCover}
            onClose={onClose}
            onPrev={onPrev}
            onNext={onNext}
            onEdit={onEdit}
            onDelete={onDelete}
            onSetCover={onSetCover}
          />
        )}
      </AnimatePresence>,
      document.body,
    )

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

                {memory.has_music && (
                  <MusicPlayer memoryId={memory.id} start={memory.music_start ?? 0} title={memory.music_title} />
                )}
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
                    {canEdit && (
                      <button type="button" className="icon-btn" onClick={onEdit} title="Editar">
                        <Icon name="edit" size={18} />
                      </button>
                    )}
                    {canDelete && (
                      <button type="button" className="icon-btn danger" onClick={onDelete} title="Borrar">
                        <Icon name="trash" size={18} />
                      </button>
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

/** Canción del recuerdo en el visor móvil: solo el nombre, con su botón y ecualizador */
function MusicChip({ memoryId, start, title }: { memoryId: string; start: number; title: string }) {
  const music = useMusic()
  const mine = music.memoryId === memoryId
  const playing = mine && music.playing
  useEffect(() => {
    void playClip('viewer', memoryId, start)
    return () => stopClip('viewer')
  }, [memoryId, start])
  return (
    <button
      type="button"
      className={`mv-chip mv-music ${playing ? 'playing' : ''}`}
      onClick={() => (playing ? pauseClip() : mine ? resume() : void playClip('viewer', memoryId, start))}
      aria-label={playing ? 'Pausar música' : 'Reproducir música'}
    >
      <span className="mv-music-btn">
        <Icon name={playing ? 'pause' : 'play'} size={11} />
      </span>
      <span className="mv-chip-text">{title || 'Nuestra canción'}</span>
      <span className="eq" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    </button>
  )
}

/** Visor de la app móvil: la foto protagonista y debajo solo lo necesario */
function MobileViewer({
  memory,
  photo,
  thumb,
  video,
  index,
  total,
  sinceStart,
  togetherWord,
  color,
  canEdit,
  canDelete,
  isOwner,
  isCover,
  onClose,
  onPrev,
  onNext,
  onEdit,
  onDelete,
  onSetCover,
}: {
  memory: Memory
  photo: string | null
  thumb: string | null
  video: string | null
  index: number
  total: number
  sinceStart: number | null
  togetherWord: string
  color?: AlbumColor
  canEdit: boolean
  canDelete: boolean
  isOwner: boolean
  isCover: boolean
  onClose: () => void
  onPrev: (() => void) | null
  onNext: (() => void) | null
  onEdit: () => void
  onDelete: () => void
  onSetCover: () => void
}) {
  const toast = useToast()
  const [menu, setMenu] = useState(false)
  const [sharing, setSharing] = useState<number | null>(null)
  const [dir, setDir] = useState(0)
  const swipe = useRef<number | null>(null)
  const go = (d: number) => {
    const fn = d < 0 ? onPrev : onNext
    if (!fn) return
    setDir(d)
    setMenu(false)
    fn()
  }
  const badge =
    sinceStart === null ? null : sinceStart === 0 ? 'Su primer día' : `Día ${(sinceStart + 1).toLocaleString('es-MX')} ${togetherWord}`

  async function onShare() {
    if (sharing !== null) return
    setMenu(false)
    setSharing(0)
    if (memory.has_music) pauseClip()
    try {
      const file = await createShareFile({ memory, albumColor: color, badge }, (p) => setSharing(p))
      const text = `${memory.title ? `${memory.title} · ` : ''}${formatDate(memory.date)} 💞 Hecho con Florisa`
      const r = await shareFile(file, text)
      if (r === 'downloaded') toast(file.type.startsWith('video') ? 'Video guardado en descargas 🎬' : 'Imagen guardada en descargas ✨')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo compartir', 'error')
    } finally {
      setSharing(null)
    }
  }

  return (
    <motion.div className="mv" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      {thumb && <img className="mv-ambient" src={thumb} alt="" aria-hidden="true" />}

      <header className="mv-top">
        <button type="button" className="mv-icon" onClick={onClose} aria-label="Cerrar">
          <Icon name="close" size={20} />
        </button>
        {total > 1 && index >= 0 && (
          <span className="mv-count">
            {index + 1} <small>/ {total}</small>
          </span>
        )}
        <span className="mv-top-actions">
          <button type="button" className="mv-icon" onClick={onShare} aria-label="Compartir recuerdo">
            <Icon name="share" size={19} />
          </button>
          {(canEdit || canDelete || isOwner) && (
            <button type="button" className={`mv-icon ${menu ? 'on' : ''}`} onClick={() => setMenu((v) => !v)} aria-label="Más opciones">
              <span className="mv-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            </button>
          )}
        </span>
        <AnimatePresence>
          {menu && (
            <motion.div
              className="mv-menu glass glass-strong"
              initial={{ opacity: 0, y: -6, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.95 }}
              role="menu"
            >
              {isOwner && (
                <button type="button" onClick={() => (setMenu(false), onSetCover())}>
                  <Icon name="star" size={16} /> {isCover ? 'Quitar de portada' : 'Poner de portada'}
                </button>
              )}
              {canEdit && (
                <button type="button" onClick={() => (setMenu(false), onEdit())}>
                  <Icon name="edit" size={16} /> Editar recuerdo
                </button>
              )}
              {canDelete && (
                <button type="button" className="danger" onClick={() => (setMenu(false), onDelete())}>
                  <Icon name="trash" size={16} /> Borrar
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      <div
        className="mv-stage"
        onPointerDown={(e) => (swipe.current = e.clientX)}
        onPointerUp={(e) => {
          if (swipe.current === null) return
          const dx = e.clientX - swipe.current
          swipe.current = null
          if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1)
        }}
        onPointerCancel={() => (swipe.current = null)}
      >
        <AnimatePresence mode="popLayout" initial={false} custom={dir}>
          <motion.div
            key={memory.id}
            className="mv-media"
            initial={{ opacity: 0, x: dir * 80, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: dir * -80, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 260, damping: 28 }}
          >
            {memory.has_video ? (
              video ? (
                <video src={video} controls autoPlay playsInline loop muted={memory.has_music} poster={thumb ?? undefined} />
              ) : (
                thumb && <img src={thumb} alt="" className="loading-blur" />
              )
            ) : (
              (photo || thumb) && <img src={photo ?? thumb!} alt={memory.title} className={photo ? '' : 'loading-blur'} draggable={false} />
            )}
          </motion.div>
        </AnimatePresence>
        {onPrev && (
          <button type="button" className="mv-nav prev" onClick={() => go(-1)} aria-label="Anterior">
            <Icon name="back" size={18} />
          </button>
        )}
        {onNext && (
          <button type="button" className="mv-nav next" onClick={() => go(1)} aria-label="Siguiente">
            <Icon name="next" size={18} />
          </button>
        )}
      </div>

      <motion.section
        key={`sheet-${memory.id}`}
        className="mv-sheet"
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        <div className="mv-chips">
          <span className="mv-pill">
            <Icon name="calendar" size={12} /> {formatDate(memory.date)}
          </span>
          {badge && (
            <span className="mv-pill mv-pill-love">
              <Icon name="heart" size={12} /> {badge}
            </span>
          )}
        </div>
        {memory.title && <h2 className="mv-title">{memory.title}</h2>}
        {memory.note && <p className="mv-note">{memory.note}</p>}
        {(memory.location || memory.has_music) && (
          <div className="mv-meta">
            {memory.location && (
              <a
                className="mv-chip"
                href={memory.lat !== null && memory.lng !== null ? googleMapsLink(memory.lat, memory.lng) : mapsLink(memory.location)}
                target="_blank"
                rel="noreferrer"
              >
                <Icon name="pin" size={12} /> <span className="mv-chip-text">{memory.location}</span>
              </a>
            )}
            {memory.has_music && <MusicChip memoryId={memory.id} start={memory.music_start ?? 0} title={memory.music_title} />}
          </div>
        )}
        <div className="mv-foot">
          <span className="mv-author">
            <Avatar
              name={memory.author_name}
              size={26}
              src={avatarPath({ id: memory.created_by, has_avatar: memory.author_has_avatar, avatar_v: memory.author_avatar_v })}
            />
            <small>{memory.author_name}</small>
          </span>
          <button type="button" className="mv-share" onClick={onShare} disabled={sharing !== null}>
            <Icon name="share" size={16} /> Compartir
          </button>
        </div>
      </motion.section>

      <AnimatePresence>
        {sharing !== null && (
          <motion.div className="mv-making" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="mv-making-card glass glass-strong">
              <span className="mv-making-ring" style={{ '--p': sharing } as React.CSSProperties}>
                <Icon name={memory.has_music ? 'video' : 'image'} size={22} />
              </span>
              <b>{memory.has_music ? 'Creando tu video con música…' : 'Preparando tu imagen…'}</b>
              <small>
                {memory.has_music
                  ? `${Math.round(sharing * CLIP_SECONDS)} de ${CLIP_SECONDS} s · foto, canción, lugar y mensaje`
                  : 'Foto, fecha, lugar y mensaje con la marca de Florisa'}
              </small>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
