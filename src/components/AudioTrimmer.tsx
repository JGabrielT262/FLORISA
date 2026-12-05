import { useEffect, useRef, useState } from 'react'
import { CLIP_SECONDS, stopClip } from '../music'
import { decodeSong } from '../audioClip'
import { Icon } from './ui'

const RES = 4 // picos por segundo
const VIEW_BARS = 64
const MINI_BARS = 90
const VIEW_SPAN = 45 // segundos visibles en la onda grande

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Lee la canción y saca su volumen cada 1/4 de segundo (de 0 a 1). */
async function waveform(src: string): Promise<{ peaks: number[]; duration: number }> {
  const audio = await decodeSong(src)
  const data = audio.getChannelData(0)
  const n = Math.max(1, Math.ceil(audio.duration * RES))
  const step = Math.max(1, Math.floor(data.length / n))
  const peaks: number[] = []
  for (let i = 0; i < n; i++) {
    let max = 0
    for (let j = i * step; j < (i + 1) * step && j < data.length; j += 32) max = Math.max(max, Math.abs(data[j]!))
    peaks.push(max)
  }
  const top = Math.max(...peaks, 0.01)
  return { peaks: peaks.map((p) => p / top), duration: audio.duration }
}

/** Alturas de `count` barras para el tramo [from, to) de la canción. */
function bars(peaks: number[], from: number, to: number, count: number) {
  const out: number[] = []
  const per = (to - from) / count
  for (let i = 0; i < count; i++) {
    const a = Math.floor((from + i * per) * RES)
    const b = Math.max(a + 1, Math.floor((from + (i + 1) * per) * RES))
    let m = 0
    for (let k = a; k < b && k < peaks.length; k++) m = Math.max(m, peaks[k]!)
    out.push(Math.max(0.08, m))
  }
  return out
}

/**
 * Elige qué 15 segundos de la canción suenan. La onda grande muestra el tramo
 * alrededor del fragmento (se arrastra como una cinta); la barra fina de abajo
 * es la canción entera, para saltar rápido a cualquier parte.
 */
export function AudioTrimmer({ src, start, onChange }: { src: string; start: number; onChange: (s: number) => void }) {
  const [wave, setWave] = useState<{ peaks: number[]; duration: number } | null>(null)
  const [playing, setPlaying] = useState(false)
  const [pos, setPos] = useState(0)
  const [dragging, setDragging] = useState(false)
  const audio = useRef<HTMLAudioElement | null>(null)
  const track = useRef<HTMLDivElement>(null)
  const mini = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; start: number; moved: boolean } | null>(null)
  const startRef = useRef(start)
  startRef.current = start

  useEffect(() => {
    let alive = true
    setWave(null)
    waveform(src)
      .then((w) => alive && setWave(w))
      .catch(() => {
        const a = new Audio(src)
        a.addEventListener('loadedmetadata', () => {
          if (alive) setWave({ peaks: Array(Math.ceil(a.duration * RES)).fill(0.5), duration: a.duration })
        })
      })
    return () => {
      alive = false
    }
  }, [src])

  useEffect(() => {
    const a = new Audio(src)
    a.preload = 'auto'
    audio.current = a
    let raf = 0
    const tick = () => {
      const s = startRef.current
      if (!a.paused) {
        if (a.currentTime >= s + CLIP_SECONDS || a.currentTime < s - 0.5) a.currentTime = s
        setPos(a.currentTime)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    a.addEventListener('play', () => setPlaying(true))
    a.addEventListener('pause', () => setPlaying(false))
    return () => {
      cancelAnimationFrame(raf)
      a.pause()
      audio.current = null
    }
  }, [src])

  const duration = wave?.duration ?? 0
  const clip = Math.min(CLIP_SECONDS, duration || CLIP_SECONDS)
  const maxStart = Math.max(0, duration - clip)
  const movable = maxStart > 0.5
  // Tramo visible de la onda grande: centrado en el fragmento
  const span = Math.min(duration || VIEW_SPAN, VIEW_SPAN)
  const viewFrom = Math.max(0, Math.min(duration - span, start + clip / 2 - span / 2))
  const winX = span ? ((start - viewFrom) / span) * 100 : 0
  const winW = span ? (clip / span) * 100 : 100

  function setStart(s: number, play = false) {
    const v = Math.round(Math.max(0, Math.min(maxStart, s)) * 10) / 10
    startRef.current = v
    onChange(v)
    const a = audio.current
    if (a && (play || !a.paused)) {
      a.currentTime = v
      if (play) {
        stopClip()
        void a.play().catch(() => {})
      }
    }
  }

  function toggle() {
    const a = audio.current
    if (!a) return
    if (a.paused) {
      stopClip()
      if (a.currentTime < start || a.currentTime >= start + clip) a.currentTime = start
      void a.play().catch(() => {})
    } else a.pause()
  }

  const capture = (e: React.PointerEvent) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* sin captura: igual funciona */
    }
  }

  // Onda grande: arrastrar mueve la cinta; un toque centra el fragmento ahí
  const trackEvents = {
    onPointerDown: (e: React.PointerEvent) => {
      if (!duration || !movable) return
      drag.current = { x: e.clientX, start, moved: false }
      setDragging(true)
      capture(e)
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current
      if (!d || !track.current) return
      const dx = e.clientX - d.x
      if (Math.abs(dx) > 4) d.moved = true
      if (!d.moved) return
      const w = track.current.getBoundingClientRect().width
      // Canción larga: la onda se arrastra como una cinta (hacia la izquierda avanza).
      // Canción corta: se arrastra el recuadro directamente.
      const sign = duration > VIEW_SPAN ? -1 : 1
      setStart(d.start + sign * (dx / w) * span)
    },
    onPointerUp: (e: React.PointerEvent) => {
      const d = drag.current
      drag.current = null
      setDragging(false)
      if (!d || !track.current) return
      if (!d.moved) {
        const r = track.current.getBoundingClientRect()
        const t = viewFrom + ((e.clientX - r.left) / r.width) * span
        setStart(t - clip / 2, true)
      } else setStart(startRef.current, true)
    },
    onPointerCancel: () => {
      drag.current = null
      setDragging(false)
    },
  }

  // Barra fina: la canción completa
  const miniAt = (clientX: number) => {
    const r = mini.current!.getBoundingClientRect()
    return ((clientX - r.left) / r.width) * duration - clip / 2
  }
  const miniEvents = {
    onPointerDown: (e: React.PointerEvent) => {
      if (!duration || !movable) return
      drag.current = { x: e.clientX, start, moved: true }
      setDragging(true)
      capture(e)
      setStart(miniAt(e.clientX))
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (drag.current) setStart(miniAt(e.clientX))
    },
    onPointerUp: () => {
      if (drag.current) setStart(startRef.current, true)
      drag.current = null
      setDragging(false)
    },
  }

  const viewBars = wave ? bars(wave.peaks, viewFrom, viewFrom + span, VIEW_BARS) : Array(VIEW_BARS).fill(0.3)
  const miniBars = wave ? bars(wave.peaks, 0, duration, MINI_BARS) : Array(MINI_BARS).fill(0.3)

  return (
    <div className={`trimmer${dragging ? ' is-dragging' : ''}`}>
      <button type="button" className="trimmer-play" onClick={toggle} aria-label={playing ? 'Pausar' : 'Escuchar fragmento'}>
        <Icon name={playing ? 'pause' : 'play'} size={18} />
      </button>
      <div className="trimmer-main">
        <div ref={track} className={`trimmer-track ${wave ? '' : 'loading'} ${movable ? '' : 'fixed'}`} {...trackEvents}>
          <div className="trimmer-bars" aria-hidden="true">
            {viewBars.map((p, i) => {
              const t = viewFrom + ((i + 0.5) / VIEW_BARS) * span
              const inside = t >= start && t <= start + clip
              const played = inside && playing && t <= pos
              return <i key={i} className={played ? 'played' : inside ? 'in' : ''} style={{ height: `${Math.round(p * 100)}%` }} />
            })}
          </div>
          {duration > 0 && (
            <div className="trimmer-window" style={{ left: `${winX}%`, width: `${winW}%` }}>
              <span className="trimmer-tag">{fmt(start)}</span>
              {playing && <span className="trimmer-head" style={{ left: `${((pos - start) / clip) * 100}%` }} />}
            </div>
          )}
        </div>
        {movable && (
          <div ref={mini} className="trimmer-mini" aria-label="Toda la canción" {...miniEvents}>
            {miniBars.map((p, i) => (
              <i key={i} style={{ height: `${Math.round(p * 100)}%` }} />
            ))}
            <span className="trimmer-mini-win" style={{ left: `${(start / duration) * 100}%`, width: `${Math.max(1.2, (clip / duration) * 100)}%` }} />
          </div>
        )}
        <div className="trimmer-info">
          <button type="button" className="trimmer-nudge" disabled={!movable || start <= 0} onClick={() => setStart(start - 1, true)} aria-label="Un segundo antes">
            −1 s
          </button>
          <span className="trimmer-range">
            <b>{fmt(start)}</b> – <b>{fmt(start + clip)}</b>
            <small className="muted"> de {fmt(duration)}</small>
          </span>
          <button type="button" className="trimmer-nudge" disabled={!movable || start >= maxStart} onClick={() => setStart(start + 1, true)} aria-label="Un segundo después">
            +1 s
          </button>
        </div>
        <small className="trimmer-hint muted">
          {!wave
            ? 'Leyendo la canción…'
            : movable
              ? 'Arrastra la onda o toca la barra de abajo para elegir. Solo se guardarán estos 15 s.'
              : 'Este es el fragmento guardado. Para elegir otra parte, vuelve a cargar la canción.'}
        </small>
      </div>
    </div>
  )
}
