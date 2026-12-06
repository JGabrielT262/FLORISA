import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { listMemories, onThisDay } from '../api'
import { CLIP_SECONDS, pauseClip, playClip, preloadMusic, resume, stopClip, useMusic } from '../music'
import { colorVars, COLORS, formatDate, isoOf, useMediaUrl } from '../lib'
import { onMemoriesRequested } from '../notify'
import type { AlbumColor, AlbumSummary, Memory, OnThisDayItem } from '../types'
import { Icon, useScrollLock } from './ui'

/** Duración de cada foto en el visor de estados (con canción dura su fragmento completo) */
const STORY_MS = 5000
const MUSIC_MS = CLIP_SECONDS * 1000

/* Detalles de los recuerdos (título, mensaje, lugar, canción), una sola descarga por álbum */
const albumCache = new Map<string, Promise<Memory[]>>()
function albumMemories(albumId: string) {
  let p = albumCache.get(albumId)
  if (!p) {
    p = listMemories(albumId).catch(() => {
      albumCache.delete(albumId)
      return []
    })
    albumCache.set(albumId, p)
  }
  return p
}

/** Un grupo del visor: un álbum (lo más reciente) o los recuerdos de "un día como hoy" */
type StoryGroup = {
  key: string
  name: string
  color: AlbumColor
  memories?: boolean
  slides: { id: string; albumId: string; label?: string; caption?: string }[]
}

function StoryThumb({ id }: { id: string }) {
  const url = useMediaUrl(id, 'thumb')
  return url ? <img src={url} alt="" draggable={false} /> : <span className="wstory-empty" />
}

const yearsLabel = (n: number) => (n === 1 ? 'Hace 1 año' : `Hace ${n} años`)

export function StoriesBar({
  albums,
  onCreate,
  onOpenAlbum,
}: {
  albums: AlbumSummary[]
  onCreate: () => void
  onOpenAlbum: (id: string) => void
}) {
  const [memories, setMemories] = useState<OnThisDayItem[]>([])
  const [viewing, setViewing] = useState<number | null>(null)

  useEffect(() => {
    let alive = true
    onThisDay(isoOf(new Date()), 1)
      .then((r) => alive && setMemories(r))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const groups: StoryGroup[] = []
  if (memories.length) {
    groups.push({
      key: 'on-this-day',
      name: 'Un día como hoy',
      color: memories[0]!.album_color,
      memories: true,
      slides: memories.map((m) => ({
        id: m.id,
        albumId: m.album_id,
        label: `${yearsLabel(m.years_ago)} · ${m.album_name}`,
        caption: m.title || undefined,
      })),
    })
  }
  for (const a of albums) {
    if (!a.preview_ids.length) continue
    groups.push({
      key: a.id,
      name: a.name,
      color: a.color,
      slides: a.preview_ids.map((id) => ({
        id,
        albumId: a.id,
        label: a.last_date ? formatDate(a.last_date) : undefined,
      })),
    })
  }

  // tocar la notificación de recuerdos abre directamente el visor
  const hasMemories = memories.length > 0
  const [wantMemories, setWantMemories] = useState(false)
  useEffect(() => onMemoriesRequested(() => setWantMemories(true)), [])
  useEffect(() => {
    if (wantMemories && hasMemories) {
      setWantMemories(false)
      setViewing(0)
    }
  }, [wantMemories, hasMemories])
  const view = viewing

  return (
    <>
      <div className="wstories" role="list">
        <button type="button" className="wstory wstory-new" onClick={onCreate} role="listitem">
          <span className="wstory-pic">
            <span className="wstory-plus">
              <Icon name="plus" size={24} />
            </span>
          </span>
          <span className="wstory-name">Nuevo álbum</span>
        </button>
        {groups.map((g, i) => (
          <motion.button
            type="button"
            key={g.key}
            role="listitem"
            className={`wstory ${g.memories ? 'wstory-memory' : ''}`}
            style={colorVars(g.color)}
            initial={{ opacity: 0, scale: 0.7, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 20, delay: 0.05 * i }}
            whileTap={{ scale: 0.93 }}
            onClick={() => setViewing(i)}
            aria-label={g.memories ? 'Ver recuerdos de un día como hoy' : `Ver lo más reciente de ${g.name}`}
          >
            <span className="wstory-pic">
              <span className="wstory-photo">
                <StoryThumb id={g.slides[0]!.id} />
              </span>
              {g.memories && (
                <span className="wstory-tag">
                  <Icon name="sparkle" size={11} /> {yearsLabel(memories[0]!.years_ago)}
                </span>
              )}
            </span>
            <span className="wstory-name">{g.name}</span>
          </motion.button>
        ))}
      </div>
      {createPortal(
        <AnimatePresence>
          {view !== null && groups[view] && (
            <StoryViewer
              key="viewer"
              groups={groups}
              start={view}
              onClose={() => setViewing(null)}
              onOpenAlbum={(id) => {
                setViewing(null)
                onOpenAlbum(id)
              }}
            />
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  )
}

function StoryPhoto({ id, video, onReady }: { id: string; video: boolean; onReady: () => void }) {
  const clip = useMediaUrl(id, 'video', video)
  const url = useMediaUrl(id, 'photo', !video)
  const thumb = useMediaUrl(id, 'thumb')
  const src = url ?? thumb
  // los videos no tienen foto: si en 2,5 s no llega, avanza con la miniatura
  useEffect(() => {
    if (!thumb) return
    const t = setTimeout(onReady, 2500)
    return () => clearTimeout(t)
  }, [thumb, onReady])
  return (
    <>
      {src && <img className="wstory-bg" src={src} alt="" aria-hidden />}
      {video && clip ? (
        <video className="wstory-img" src={clip} autoPlay muted loop playsInline onPlaying={onReady} poster={thumb ?? undefined} />
      ) : (
        src && <img className="wstory-img" src={src} alt="" draggable={false} onLoad={url ? onReady : undefined} />
      )}
    </>
  )
}

/** Visor a pantalla completa: avanza solo, toque a la izquierda/derecha para ir atrás/adelante */
function StoryViewer({
  groups,
  start,
  onClose,
  onOpenAlbum,
}: {
  groups: StoryGroup[]
  start: number
  onClose: () => void
  onOpenAlbum: (id: string) => void
}) {
  useScrollLock(true)
  const [gi, setGi] = useState(start)
  const [pi, setPi] = useState(0)
  const [ready, setReady] = useState(false)
  const [paused, setPaused] = useState(false)
  const group = groups[gi]!
  const slides = group.slides
  const slide = slides[pi]!
  const elapsedMs = useRef(0)
  const [progress, setProgress] = useState(0)
  const [details, setDetails] = useState<Map<string, Memory>>(new Map())
  const info = details.get(slide.id)
  const music = useMusic()
  const [muted, setMuted] = useState(false)
  const slideMs = info?.has_music ? MUSIC_MS : STORY_MS

  // trae los detalles del álbum de la foto actual
  useEffect(() => {
    let alive = true
    void albumMemories(slide.albumId).then((list) => {
      if (!alive || !list.length) return
      setDetails((prev) => {
        const m = new Map(prev)
        for (const x of list) m.set(x.id, x)
        return m
      })
    })
    return () => {
      alive = false
    }
  }, [slide.albumId])

  // la canción del recuerdo suena mientras se ve (con fundido entre una y otra)
  useEffect(() => {
    if (!info?.has_music || muted) {
      stopClip('stories', 600)
      return
    }
    void playClip('stories', info.id, info.music_start ?? 0, 900)
  }, [info?.id, info?.has_music, info?.music_start, muted])
  useEffect(() => () => stopClip('stories', 700), [])
  // precarga la música de las fotos que siguen (y del siguiente estado)
  useEffect(() => {
    const next = [...slides.slice(pi + 1, pi + 4), groups[gi + 1]?.slides[0]]
    preloadMusic(next.map((s) => (s && details.get(s.id)?.has_music ? s.id : null)))
    // también trae los detalles del siguiente estado para saber si tiene canción
    const ng = groups[gi + 1]?.slides[0]
    if (ng) void albumMemories(ng.albumId).then((list) => {
      const m = list.find((x) => x.id === ng.id)
      if (m?.has_music) preloadMusic([m.id])
    })
  }, [gi, pi, details, slides, groups])
  useEffect(() => {
    if (!info?.has_music || muted) return
    if (paused) pauseClip()
    else if (music.memoryId === info.id && !music.playing) resume()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused])

  const next = () => {
    if (pi < slides.length - 1) setPi(pi + 1)
    else if (gi < groups.length - 1) {
      setGi(gi + 1)
      setPi(0)
    } else onClose()
  }
  const prev = () => {
    if (pi > 0) setPi(pi - 1)
    else if (gi > 0) {
      setGi(gi - 1)
      setPi(groups[gi - 1]!.slides.length - 1)
    } else {
      elapsedMs.current = 0
      setProgress(0)
    }
  }

  // reinicia el avance en cada foto
  useEffect(() => {
    elapsedMs.current = 0
    setProgress(0)
    setReady(false)
  }, [gi, pi])
  const markReady = useRef(() => setReady(true)).current

  // temporizador: solo corre cuando la foto ya cargó y no está en pausa
  const nextRef = useRef(next)
  nextRef.current = next
  useEffect(() => {
    if (!ready || paused) return
    let last = performance.now()
    let raf = 0
    const tick = (now: number) => {
      elapsedMs.current += now - last
      last = now
      const p = Math.min(1, elapsedMs.current / slideMs)
      setProgress(p)
      if (p >= 1) nextRef.current()
      else raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [ready, paused, gi, pi, slideMs])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight') nextRef.current()
      else if (e.key === 'ArrowLeft') prev()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const c = COLORS[group.color] ?? COLORS.rose
  return (
    <motion.div
      className="wstory-viewer"
      style={colorVars(group.color)}
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.92 }}
      transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
      onPointerDown={() => setPaused(true)}
      onPointerUp={() => setPaused(false)}
      onPointerCancel={() => setPaused(false)}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={`${group.key}-${slide.id}`}
          className="wstory-stage"
          initial={{ opacity: 0, scale: 1.04 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35 }}
        >
          <StoryPhoto id={slide.id} video={Boolean(info?.has_video)} onReady={markReady} />
        </motion.div>
      </AnimatePresence>

      <div className="wstory-top">
        <div className="wstory-bars">
          {slides.map((s, i) => (
            <span key={s.id}>
              <i style={{ transform: `scaleX(${i < pi ? 1 : i === pi ? progress : 0})` }} />
            </span>
          ))}
        </div>
        <div className="wstory-head">
          <span className="wstory-head-pic" style={{ background: `linear-gradient(135deg, ${c.a}, ${c.b})` }}>
            {group.memories ? <Icon name="sparkle" size={18} /> : <StoryThumb id={slides[0]!.id} />}
          </span>
          <span className="wstory-head-text">
            <b>{group.name}</b>
            {slide.label && <small>{slide.label}</small>}
          </span>
          {info?.has_music && (
            <button
              type="button"
              className="wstory-close"
              aria-label={muted ? 'Activar música' : 'Silenciar música'}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setMuted((v) => !v)}
            >
              <Icon name={muted ? 'mute' : 'volume'} size={20} />
            </button>
          )}
          <button
            type="button"
            className="wstory-close"
            aria-label="Cerrar"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onClose}
          >
            <Icon name="close" size={22} />
          </button>
        </div>
      </div>

      {/* zonas de toque: izquierda atrás, derecha adelante */}
      <button type="button" className="wstory-tap left" aria-label="Anterior" onClick={prev} />
      <button type="button" className="wstory-tap right" aria-label="Siguiente" onClick={next} />

      <div className="wstory-foot">
        <AnimatePresence mode="wait">
          <motion.div
            key={slide.id}
            className="wstory-details"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.3 }}
          >
            {(info?.title || slide.caption) && <h3 className="wstory-title">{info?.title || slide.caption}</h3>}
            {info?.note && <p className="wstory-note">“{info.note}”</p>}
            {info && (
              <div className="wstory-chips">
                <span>
                  <Icon name="calendar" size={12} /> {formatDate(info.date)}
                </span>
                {info.location && (
                  <span>
                    <Icon name="pin" size={12} /> {info.location}
                  </span>
                )}
                {info.has_music && (
                  <span className={`wstory-music ${music.memoryId === info.id && music.playing ? 'on' : ''}`}>
                    <span className="wstory-eq" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                    {info.music_title || 'Nuestra canción'}
                  </span>
                )}
              </div>
            )}
            {info && (
              <small className="wstory-author">
                <Icon name="user" size={11} /> Subido por {info.author_name}
              </small>
            )}
          </motion.div>
        </AnimatePresence>
        <button
          type="button"
          className="btn btn-primary wstory-open"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => onOpenAlbum(slide.albumId)}
        >
          Abrir álbum <Icon name="next" size={16} />
        </button>
      </div>
    </motion.div>
  )
}
